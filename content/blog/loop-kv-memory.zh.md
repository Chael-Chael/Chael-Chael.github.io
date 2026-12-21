> 状态：综述 + 机理分析 + 玩具实验。实验都在一张笔记本 GPU 上完成（字符级语言模型，244 万参数），只用来检验机理，不代表大模型上的效果。

## RNN 把整个过去压进一个向量，注意力把它换成了可以查询的 KV

RNN 处理序列的方式是：读到第 $t$ 个词时，用上一步的状态和当前输入算出新状态，

$$
h_t = f(h_{t-1},\, x_t).
$$

过去发生的一切，只能通过 $h_{t-1}$ 这一个 $d$ 维向量传下来<sup>[1](#r1)</sup>。这带来两个问题。

**容量**。不管前面有 10 个词还是 1000 个词，都要塞进同样大小的向量。后来的信息会覆盖先前的信息，越早的内容越难取回。Bahdanau 等人在机器翻译里看得最清楚：编码器把整句话压成一个定长向量交给解码器，句子越长，译文越差<sup>[2](#r2)</sup>。

**串行**。$h_t$ 必须等 $h_{t-1}$ 算完。训练时没法在序列长度上并行，梯度也要沿着这条链一步步往回传，越传越弱<sup>[3](#r3)</sup>。

注意力的做法是，不再要求过去被压缩成一个状态。每个位置留下自己的 key 和 value，当前位置用 query 去查，需要哪一条就读哪一条<sup>[2](#r2)</sup>：

$$
o_t = \sum_{j \le t} \operatorname{softmax}_j\!\left(q_t^\top k_j / \sqrt{d}\right) v_j .
$$

Transformer 把这一步推到底，干脆去掉了循环<sup>[4](#r4)</sup>。记忆的大小随序列长度增长，不再有容量上限；第 $t$ 个位置的计算也不依赖第 $t-1$ 个位置的计算结果，整段序列可以并行训练。

一个直接的检验是多查询联想召回（MQAR）<sup>[5](#r5)</sup>：先给出 $K$ 对“键 → 值”，再按随机顺序把这些键问一遍，模型要答出对应的值。注意力只需要找到同一个键上次出现的位置，再读出它后面的那个值；RNN 必须把 $K$ 对映射都存进状态里。

<viz-figure data-src="/data/blog/loop-kv-memory/mqar.json">
</viz-figure>

<!-- E1 结论段：待实验结果 -->

## 循环 Transformer 在深度方向上又造出了同一个瓶颈

循环 Transformer（looped Transformer）把同一组层反复使用：一组 $L$ 层的块跑 $N$ 圈，就得到 $NL$ 层的计算深度，参数量却只有 $L$ 层<sup>[6](#r6),[7](#r7),[8](#r8)</sup>。圈和圈之间的标准接法是**圈间残差**（loop residual）：上一圈的输出直接作为下一圈的输入，

$$
z^{r}_t = \operatorname{Block}\!\left(z^{r-1}_{\le t}\right).
$$

把这个式子和 RNN 的式子放在一起看，结构几乎一样，只是递推的方向从“序列”换成了“深度”：

| | RNN（序列方向） | 循环 Transformer（深度方向） |
|---|---|---|
| 递推变量 | 第 $t$ 个词 | 第 $r$ 圈 |
| 唯一的通道 | 状态 $h_{t-1}$ | 残差流 $z^{r-1}_t$ |
| 容量问题 | 整个过去挤进一个向量 | 前面所有圈、所有层的结果挤进一个向量 |
| 串行问题 | $h_t$ 要等 $h_{t-1}$ | $z^r_t$ 要等 $z^{r-1}_t$：生成每个词都要把 $N$ 圈依次跑完 |

MoLT 论文把这两点概括为信息稀释（information dilution）和逐圈串行解码<sup>[9](#r9)</sup>。第一点让多跑几圈的收益递减：后面的圈只能看到前面所有计算的一个压缩摘要。第二点让推理变慢：跑 $N$ 圈，每个词就要走 $N$ 遍整个网络。

既然是同一个瓶颈，就可以试同一个解法：**不要求前面的计算被压进一个向量，而是把它们留成 KV，让后面的层按需去查。**

## 深度方向的“注意力”，已经有好几条线索

在 MoLT 之前，已经有不少工作在不同位置做过这件事。按“读的是哪里的 KV”分组：

**同一个词、更早的层（不循环）**。DenseFormer 让每一层读取前面所有层输出的加权平均，权重是学出来的常数<sup>[10](#r10)</sup>。Attention Residuals 把残差连接换成对前面各层输出的 softmax 注意力，权重随输入变化<sup>[11](#r11)</sup>。Mixture-of-Depths Attention（MoDA）更进一步，让每一层在同一个 softmax 里同时读“序列 KV”（前面的词）和“深度 KV”（同一个词在更低层的 KV）<sup>[12](#r12)</sup>。这些方法都只在一次前向里读，没有涉及循环。

**更早的词、更高的层**。Transformer-XL 缓存上一段的隐藏状态，但只在同一层之间传递<sup>[13](#r13)</sup>。Feedback Transformer 让每一层都去读前面各词的“全层混合”表示，于是低层也能看到前面词的高层结论；代价是训练必须逐词串行，失去了 Transformer 的并行性<sup>[14](#r14)</sup>。Staircase Attention 把这种反馈改成按块递推<sup>[15](#r15)</sup>。Layer-Condensed KV Cache（LCKV）让所有层只读前面各词顶层的 KV，并且用“并行迭代若干次”的方式来训练这种反馈：因为每个词只读严格更早的词，迭代有限次就能精确收敛<sup>[16](#r16)</sup>。这个“严格下三角、有限步收敛”的性质，下面会再出现。

**把 KV 的生产和读取分开**。YOCO 用前半个网络生成一份全局 KV，后半个网络只做交叉注意力去读它，于是 KV 缓存只存一份<sup>[17](#r17)</sup>。

**循环模型内部**。并行循环 Transformer（PLT）让不同词的不同圈错开执行来降低延迟<sup>[18](#r18)</sup>，但圈间传递的仍是残差状态。

## MoLT 的回答：圈与圈之间传 KV，而不是传残差

MoLT（Mixture-of-Loops Transformer）<sup>[9](#r9)</sup>的核心是一种注意力 MoLA：每一层的 query 在**同一个 softmax** 里，同时读序列 KV 和深度 KV，

$$
o_t = \operatorname{softmax}\!\Big(\big[\,q_t^\top K_{\text{seq}} \;\big\|\; q_t^\top K_{\text{depth}}(t)\,\big]/\sqrt{d}\Big)\,\big[\,V_{\text{seq}} \;\big\|\; V_{\text{depth}}(t)\,\big].
$$

区别只在于这两组 KV 从哪里来。论文给了两种接法。

**MoLT-R：保留残差，再加一条 KV 通道**。圈间仍然传残差，但每一层额外读取同一个词在本圈更低层、以及上一圈所有层的 KV。这对应上面的“容量”问题：前面算过的东西不必只靠残差流里的一个向量带过来，可以直接查。但 $z^r_t$ 仍然依赖 $z^{r-1}_t$，推理时还是要逐圈串行。

**MoLT-KV：彻底不传残差**。这是真正把 RNN → 注意力那一步搬到深度上的版本，它改了两处：

1. **嵌入重启**。每一圈都从词嵌入 $e(x_t)$ 重新开始，而不是从上一圈的输出开始。
2. **严格前缀的记忆 KV**。第 $r$ 圈只能通过 KV 读上一圈的输出，而且只能读**更早的词** $j<t$，读不到自己。本圈内部仍然可以读自己更低层的 KV。

于是第 $r$ 圈第 $t$ 个词只依赖它自己的输入和更早词在上一圈的结果：

$$
z^r_t = F_t\!\left(x_t,\; z^{r-1}_{<t}\right), \qquad r \ge 2 .
$$

这个依赖关系是**严格下三角**的，带来两个直接后果。

**后果一：阶梯式收敛**。第 0 个词没有前缀，跑一圈就定了。第 1 个词只依赖第 0 个词，第 0 个词定了之后再跑一圈它也定了。依此类推，**跑到第 $r$ 圈，前 $r$ 个位置就不会再变**（论文给的界是 $r \ge t+2$，见其命题 1）。整个序列跑够 $T+1$ 圈，就得到一个唯一的解 $z^\star$，满足 $z^\star_t = F_t(x_t, z^\star_{<t})$。这里不需要任何收缩性假设，和 LCKV 的有限步收敛是同一个道理<sup>[16](#r16)</sup>。

**后果二：一个词只走一遍网络**。既然 $z^\star_t$ 只依赖 $z^\star_{<t}$，生成时就可以按词的顺序直接算：新来一个词，读取前面各词已经缓存好的 $z^\star$ 记忆 KV，把网络走**一遍**，得到自己的 $z^\star_t$，再把它加入缓存。论文把这叫 MoL 解码。它的效果相当于“无限圈”的不动点，每个词的成本却只有一圈。

这里有一个很有意思的对称。MoL 解码本身又是一个**沿序列的递推**：每个词的结果要等前面的词算完。但它和 RNN 有本质区别：传下来的不是一个向量，而是一份可以查询的 KV 记忆；而且它和 Feedback Transformer 的递推几乎是同一个结构<sup>[14](#r14)</sup>。Feedback Transformer 训练时也只能逐词串行，MoLT-KV 则用**展开圈数**来并行训练它：训练时跑 2 圈，每一圈都在所有位置上并行计算，并对每一圈都算语言模型损失（论文称为 loop forcing，类比 teacher forcing）。

代价是一个训练与推理之间的落差。训练时，第 2 圈读的是第 1 圈的输出 $z^1$；推理时，MoL 解码读的是 $z^\star$，即展开无穷多圈之后的结果。两者不一样，模型在训练中从没见过 $z^\star$。论文靠三点让两者靠近：所有圈共用一个输出头并且都受监督、嵌入重启、输出和 QK 归一化。在他们的设置下，2 圈训练后 MoL 解码的 CE 和固定 2 圈解码相近<sup>[9](#r9)</sup>。

论文最终的主力模型是 U-MoLT：前半部分是一个 MoLT-KV 编码器，负责循环和构建记忆；后半部分是只读编码器输出的解码器，负责预测（类似 YOCO）。在 400B token 的预训练里，它在 700M、1.5B 稠密模型和 3B MoE 上都超过了 OLMo3；700M 规模下达到 OLMo3 最终验证 CE 只需要约 1/1.7 的 token。配合 MoL-Hybrid 解码，113M 规模的推理延迟和不循环的 OLMo3 持平（996.6 ms 对 1000.6 ms）<sup>[9](#r9)</sup>。

## 小实验：在玩具规模上看这几件事

<!-- 实验部分：待结果 -->

## 局限

- 规模很小：字符级语言模型，244 万参数，3000 步训练（约 2500 万字符）。大模型上的结论请看原论文。
- `loopkv` 每层多一个记忆投影，比 `resid` 多 0.39M 参数（2.83M 对 2.44M），比较时没有严格对齐参数量。
- 没有做超参数搜索，所有变体用同一组学习率和训练步数，对某些变体可能不公平。
- MQAR 中 GRU 的结果受训练预算影响，我们加了一组 5 倍训练步数的对照，但没有穷尽 RNN 的各种改进（例如 LSTM、门控线性 RNN、更大的状态）。

## 开放问题

- MoL 解码读的是从未在训练中见过的 $z^\star$。训练圈数、逐圈监督的权重和这道落差之间是什么关系？能不能直接在训练中采样一部分 $z^\star$？
- 序列方向上，线性注意力和状态空间模型又把 KV 压回了定长状态，用召回能力换效率。深度方向上会不会也有对应的折中：只保留最近几圈的 KV，或者把记忆压缩成少数几个槽？
- 严格前缀的约束让“自己读不到自己上一圈的结果”。这个约束丢掉了多少表达力？MoLT-R 和 MoLT-KV 的差距里，有多少来自这一点？

## 参考文献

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
