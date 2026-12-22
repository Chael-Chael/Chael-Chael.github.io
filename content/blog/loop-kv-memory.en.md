> Status: survey + mechanism analysis + toy experiments. All experiments run on one laptop GPU (a character-level language model with 2.44M parameters). They test mechanisms only and say nothing about large-model results.

## An RNN squeezes the whole past into one vector; attention replaces it with queryable KV

An RNN reads a sequence like this: at token $t$, it computes the new state from the previous state and the current input,

$$
h_t = f(h_{t-1},\, x_t).
$$

Everything that happened before can only come down through $h_{t-1}$, a single $d$-dimensional vector<sup>[1](#r1)</sup>. That causes two problems.

**Capacity.** Whether 10 or 1000 tokens came before, they all have to fit in a vector of the same size. Later information overwrites earlier information, and the older something is, the harder it is to get back. Bahdanau et al. saw this most clearly in machine translation: the encoder compresses a whole sentence into one fixed-length vector for the decoder, and the longer the sentence, the worse the translation<sup>[2](#r2)</sup>.

**Serial computation.** $h_t$ has to wait for $h_{t-1}$. Training cannot be parallelized over sequence length, and gradients flow back along this chain step by step, getting weaker as they go<sup>[3](#r3)</sup>.

Attention drops the requirement that the past be compressed into one state. Every position leaves its own key and value, and the current position queries them, reading whichever it needs<sup>[2](#r2)</sup>:

$$
o_t = \sum_{j \le t} \operatorname{softmax}_j\!\left(q_t^\top k_j / \sqrt{d}\right) v_j .
$$

The Transformer takes this all the way and removes recurrence altogether<sup>[4](#r4)</sup>. Memory grows with the sequence, so there is no capacity ceiling; and computing position $t$ no longer depends on the result at position $t-1$, so the whole sequence trains in parallel.

A direct test is multi-query associative recall (MQAR)<sup>[5](#r5)</sup>: the model first sees $K$ "key → value" pairs, then gets asked about those keys in random order and has to answer the matching values. Attention only needs to find where the same key appeared last and read the value after it; an RNN has to store all $K$ mappings in its state.

<viz-figure data-src="/data/blog/loop-kv-memory/mqar.json">
</viz-figure>

<!-- E1 conclusion: pending results -->

## The looped Transformer rebuilds the same bottleneck in depth

A looped Transformer reuses one set of layers: a block of $L$ layers run for $N$ loops gives $NL$ layers of compute depth with only $L$ layers of parameters<sup>[6](#r6),[7](#r7),[8](#r8)</sup>. The standard way to connect loops is the **loop residual**: the output of one loop is the input of the next,

$$
z^{r}_t = \operatorname{Block}\!\left(z^{r-1}_{\le t}\right).
$$

Put this next to the RNN equation and the structure is almost the same; only the direction of recurrence changes, from "sequence" to "depth":

| | RNN (sequence) | Looped Transformer (depth) |
|---|---|---|
| Recurrence over | token $t$ | loop $r$ |
| Only channel | state $h_{t-1}$ | residual stream $z^{r-1}_t$ |
| Capacity problem | the whole past in one vector | the results of every earlier loop and layer in one vector |
| Serial problem | $h_t$ waits for $h_{t-1}$ | $z^r_t$ waits for $z^{r-1}_t$: every generated token runs all $N$ loops in order |

The MoLT paper names these two points information dilution and loop-by-loop serial decoding<sup>[9](#r9)</sup>. The first makes extra loops pay off less and less: later loops only see a compressed summary of everything computed before. The second makes inference slow: with $N$ loops, every token goes through the whole network $N$ times.

If it is the same bottleneck, the same fix is worth trying: **do not require earlier computation to be squeezed into one vector; keep it as KV and let later layers query it as needed.**

## Attention over depth already has several threads

Before MoLT, a number of works did this in different places. Grouped by "whose KV gets read":

**Same token, earlier layers (no loops).** DenseFormer lets each layer read a weighted average of all earlier layers' outputs, with learned constant weights<sup>[10](#r10)</sup>. Attention Residuals replaces the residual connection with softmax attention over earlier layers' outputs, so the weights depend on the input<sup>[11](#r11)</sup>. Mixture-of-Depths Attention (MoDA) goes further: in one softmax, each layer reads both "sequence KV" (earlier tokens) and "depth KV" (the same token's KV in lower layers)<sup>[12](#r12)</sup>. All of these read within a single forward pass; none involves loops.

**Earlier tokens, higher layers.** Transformer-XL caches the previous segment's hidden states, but only passes them within the same layer<sup>[13](#r13)</sup>. Feedback Transformer has every layer read a "mix of all layers" for each earlier token, so low layers can see what high layers concluded about earlier tokens; the cost is that training must run token by token, losing the Transformer's parallelism<sup>[14](#r14)</sup>. Staircase Attention turns this feedback into a block-wise recurrence<sup>[15](#r15)</sup>. Layer-Condensed KV Cache (LCKV) has every layer read only the top-layer KV of earlier tokens, and trains this feedback by "iterating a few times in parallel": since each token reads only strictly earlier tokens, a finite number of iterations converges exactly<sup>[16](#r16)</sup>. This "strictly lower-triangular, finite-step convergence" property comes back below.

**Separating who produces KV from who reads it.** YOCO uses the first half of the network to produce one global KV and the second half only cross-attends to it, so only one KV cache is stored<sup>[17](#r17)</sup>.

**Inside looped models.** The Parallel Loop Transformer (PLT) staggers different loops of different tokens to cut latency<sup>[18](#r18)</sup>, but what passes between loops is still the residual state.

## MoLT's answer: pass KV between loops, not the residual

The core of MoLT (Mixture-of-Loops Transformer)<sup>[9](#r9)</sup> is an attention called MoLA: each layer's query reads sequence KV and depth KV **in the same softmax**,

$$
o_t = \operatorname{softmax}\!\Big(\big[\,q_t^\top K_{\text{seq}} \;\big\|\; q_t^\top K_{\text{depth}}(t)\,\big]/\sqrt{d}\Big)\,\big[\,V_{\text{seq}} \;\big\|\; V_{\text{depth}}(t)\,\big].
$$

The only difference is where the two sets of KV come from. The paper gives two wirings.

**MoLT-R: keep the residual, add a KV channel.** Loops still pass the residual, but each layer additionally reads the same token's KV from lower layers in this loop and from every layer in the previous loop. This addresses the capacity problem above: what was computed earlier no longer has to ride along in one vector of the residual stream; it can be looked up directly. But $z^r_t$ still depends on $z^{r-1}_t$, so inference is still loop-by-loop serial.

**MoLT-KV: drop the residual entirely.** This is the version that really moves the RNN → attention step into depth. It changes two things:

1. **Embedding restart.** Every loop starts again from the token embedding $e(x_t)$ instead of from the previous loop's output.
2. **Strict-prefix memory KV.** Loop $r$ can read the previous loop's output only through KV, and only for **earlier tokens** $j<t$, never itself. Within the current loop it can still read its own lower layers' KV.

So token $t$ in loop $r$ depends only on its own input and the previous loop's results for earlier tokens:

$$
z^r_t = F_t\!\left(x_t,\; z^{r-1}_{<t}\right), \qquad r \ge 2 .
$$

This dependency is **strictly lower-triangular**, with two direct consequences.

**Consequence 1: staircase convergence.** Token 0 has no prefix, so it is fixed after one loop. Token 1 depends only on token 0, so one loop after token 0 is fixed, token 1 is too. And so on: **by loop $r$, the first $r$ positions no longer change** (the paper's bound is $r \ge t+2$; see its Proposition 1). After $T+1$ loops over the whole sequence there is a unique solution $z^\star$ with $z^\star_t = F_t(x_t, z^\star_{<t})$. No contraction assumption is needed; it is the same reason LCKV converges in finitely many steps<sup>[16](#r16)</sup>.

**Consequence 2: each token passes through the network once.** Since $z^\star_t$ depends only on $z^\star_{<t}$, generation can compute it in token order directly: a new token reads the cached $z^\star$ memory KV of earlier tokens, goes through the network **once**, gets its own $z^\star_t$, and adds it to the cache. The paper calls this MoL decoding. It amounts to the fixed point of "infinitely many loops" at the cost of one loop per token.

There is a nice symmetry here. MoL decoding is itself **a recurrence along the sequence**: each token's result waits for the earlier tokens. But it differs from an RNN in kind: what is passed down is not one vector but a queryable KV memory; and its recurrence is nearly the same structure as Feedback Transformer's<sup>[14](#r14)</sup>. Feedback Transformer can only train token by token; MoLT-KV instead trains it in parallel by **unrolling loops**: during training it runs 2 loops, each computed in parallel over all positions, with a language-modeling loss on every loop (the paper calls this loop forcing, by analogy with teacher forcing).

The price is a gap between training and inference. In training, loop 2 reads loop 1's output $z^1$; at inference, MoL decoding reads $z^\star$, the result of unrolling infinitely many loops. They differ, and the model never sees $z^\star$ during training. The paper narrows the gap in three ways: one shared output head supervised on every loop, the embedding restart, and output and QK normalization. In their setup, after 2-loop training, MoL decoding's CE is close to fixed 2-loop decoding<sup>[9](#r9)</sup>.

The paper's main model is U-MoLT: the first half is a MoLT-KV encoder that loops and builds memory; the second half is a decoder that only reads the encoder output and makes predictions (similar to YOCO). In 400B-token pre-training it beats OLMo3 at 700M and 1.5B dense and at 3B MoE; at 700M it reaches OLMo3's final validation CE with about 1/1.7 of the tokens. With MoL-Hybrid decoding, inference latency at 113M matches the non-looped OLMo3 (996.6 ms vs 1000.6 ms)<sup>[9](#r9)</sup>.

## Small experiments: looking at these effects at toy scale

<!-- Experiments: pending results -->

## Limitations

- Very small scale: a character-level language model, 2.44M parameters, 3000 training steps (about 25M characters). For large-model conclusions, see the original paper.
- `loopkv` adds one memory projection per layer, 0.39M more parameters than `resid` (2.83M vs 2.44M); parameter counts were not strictly matched.
- No hyperparameter search: all variants share one learning rate and step count, which may be unfair to some.
- GRU's MQAR result depends on the training budget. We added a control with 5× the steps, but did not exhaust RNN improvements (e.g. LSTM, gated linear RNNs, larger states).

## Open questions

- MoL decoding reads a $z^\star$ never seen in training. How do the number of training loops and the weight of per-loop supervision relate to this gap? Could training sample some $z^\star$ directly?
- Along the sequence, linear attention and state-space models squeeze KV back into a fixed-size state, trading recall for efficiency. Is there a matching trade-off in depth: keeping only the last few loops' KV, or compressing memory into a few slots?
- The strict-prefix constraint means "a token cannot read its own result from the previous loop". How much expressiveness does that cost? How much of the gap between MoLT-R and MoLT-KV comes from it?

## References

1. <span id="r1"></span>Elman. [Finding Structure in Time.](https://doi.org/10.1207/s15516709cog1402_1) Cognitive Science, 1990.
2. <span id="r2"></span>Bahdanau, Cho, Bengio. [Neural Machine Translation by Jointly Learning to Align and Translate.](https://arxiv.org/abs/1409.0473) ICLR 2015.
3. <span id="r3"></span>Bengio, Simard, Frasconi. [Learning Long-Term Dependencies with Gradient Descent is Difficult.](https://doi.org/10.1109/72.279181) IEEE TNN, 1994.
4. <span id="r4"></span>Vaswani et al. [Attention Is All You Need.](https://arxiv.org/abs/1706.03762) NeurIPS 2017.
5. <span id="r5"></span>Arora et al. [Zoology: Measuring and Improving Recall in Efficient Language Models.](https://arxiv.org/abs/2312.04927) ICLR 2024.
6. <span id="r6"></span>Dehghani et al. [Universal Transformers.](https://arxiv.org/abs/1807.03819) ICLR 2019.
7. <span id="r7"></span>Geiping et al. [Scaling up Test-Time Compute with Latent Reasoning: A Recurrent Depth Approach.](https://arxiv.org/abs/2502.05171) NeurIPS 2025.
8. <span id="r8"></span>Zhu et al. [Scaling Latent Reasoning via Looped Language Models (Ouro).](https://arxiv.org/abs/2510.25741) 2025.
9. <span id="r9"></span>Zhu et al. [Mixture-of-Loops Transformer.](https://arxiv.org/abs/2611.34923) 2026.
10. <span id="r10"></span>Pagliardini et al. [DenseFormer: Enhancing Information Flow in Transformers via Depth Weighted Averaging.](https://arxiv.org/abs/2402.02622) NeurIPS 2024.
11. <span id="r11"></span>Kimi Team. [Attention Residuals.](https://arxiv.org/abs/2603.15031) 2026.
12. <span id="r12"></span>Zhu et al. [Mixture-of-Depths Attention.](https://arxiv.org/abs/2603.15619) 2026.
13. <span id="r13"></span>Dai et al. [Transformer-XL: Attentive Language Models beyond a Fixed-Length Context.](https://arxiv.org/abs/1901.02860) ACL 2019.
14. <span id="r14"></span>Fan et al. [Addressing Some Limitations of Transformers with Feedback Memory.](https://arxiv.org/abs/2002.09402) 2020.
15. <span id="r15"></span>Ju et al. [Staircase Attention for Recurrent Processing of Sequences.](https://arxiv.org/abs/2106.04279) NeurIPS 2022.
16. <span id="r16"></span>Wu, Tu. [Layer-Condensed KV Cache for Efficient Inference of Large Language Models.](https://arxiv.org/abs/2405.10637) ACL 2024.
17. <span id="r17"></span>Sun et al. [You Only Cache Once: Decoder-Decoder Architectures for Language Models.](https://arxiv.org/abs/2405.05254) NeurIPS 2024.
18. <span id="r18"></span>Wu et al. [Parallel Loop Transformer for Efficient Test-Time Computation Scaling.](https://arxiv.org/abs/2510.24824) 2025.
