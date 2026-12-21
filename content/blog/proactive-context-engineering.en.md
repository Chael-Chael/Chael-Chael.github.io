> Status: working draft of the final project review plan, synced from the collaboration draft on 2026-12-21. [TBD: my decision] marks decisions not yet made, and [To verify] marks places where I must check the original source before publishing. Every "prediction" in the text was written before the formal experiment. The formal experiment has not been run yet, and the smoke-test numbers only show that the pipeline works.

## TL;DR

More and more work is no longer done by a single agent. It is passed around among a group of agents. The common way to do a handoff today is to give the receiving agent a summary, plus a link to the original material that it can read when it needs to.

This approach assumes two things: that the receiver will go and read when it needs to, and that the content at handoff time is fresh enough. In my own plugin I found that neither is reliable. Models often know they are missing information and still don't go read it. And after the handoff, the original agent keeps working, so the receiver's content quickly goes stale and nobody tells it.

I call my approach to these two problems **Proactive Context Engineering**: when the receiver does not know what it is missing, the system notices for it and proactively sends over the changes.

The difficulty is that once old information is in the model's context it cannot be fully removed, and rewriting the middle of the context invalidates the cache and sharply raises cost. So my plan is: normally only append corrections at the end, and do the real rewrite once, at compaction time. The whole plan can be implemented purely through the DeepSeek Harness plugin interface, with no changes to the host program. The experiment revolves around a single question: after the handoff, the source changes. Does the receiver end up using the new value or the stale value, and at what cost?

As of 2026-12-21, progress is as follows:

- **The change is implemented.** The "one clear change" required by the final project review is the context lockfile (Section 3.4). The plugin records which version of a source the reader read. When the source changes, it appends a structured event to the end of the reader's message stream. The change can also propagate down the reference chain, up to three levels.
- **The code is frozen.** The change is on the branch `n1/handoff-eval`, with 76 files, and 1566 tests pass. The original and new versions are tagged: `eval/baseline` = `1bece38`, `eval/coherence-frozen` = `6e02bde`.
- **The formal experiment has not been run.** It has to wait until the grading model, decoding parameters, and token limit are fixed. The dev-set smoke test and the record of failures along the way are in Section 4.8.

---

## 1. Introduction

### 1.1 The rise of Context Engineering

In mid-2025, context engineering began to replace prompt engineering as the term most often mentioned in agent engineering. Andrej Karpathy described it as a "delicate art and science" of filling the context window with just the information that is useful for the next step [To verify: add link to the original post]. In [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), Anthropic gave a more engineering-oriented goal: find "the smallest possible set of high-signal tokens". The article also warns that a fuller window is not better: models get worse as content grows, which is called context rot.

Afterwards, several leading teams publicly described fairly consistent practices.

In [Context Engineering for AI Agents](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus), Manus says that the hit rate of the KV cache (the intermediate computation results a model caches during inference) is the single most important metric for a production agent. To preserve the cache, the context can only be appended to, never edited earlier on. When you don't want the model to use a tool, you "Mask, Don't Remove" it. Long content is stored in the file system, and only the path stays in the context.

Anthropic advocates keeping only lightweight references such as file paths and links in the context, and loading things just-in-time when needed.

Cursor goes further in [Dynamic context discovery](https://cursor.com/blog/dynamic-context-discovery): when summarizing, it stores the full chat history as a file and gives the agent only a reference to that file. Long tool outputs are also stored on disk and read on demand.

These practices converge on the same shape: **a structured summary plus a pointer to the original**. Behind this shape lies an assumption that is rarely spoken aloud: when the model needs it, it will follow the pointer back and read.

### 1.2 Multi-agent collaboration and context handoff

Over the past year, the way people use agents has changed quickly.

A new class of tools has become popular, usually called an ADE (Agent Development Environment). Tools like T3 Code, Orca, Paseo, and herdr let people run several agents at once, switch between them, and hand one agent's progress to another.

Cross-harness collaboration is also increasingly common. A harness is the program that runs an agent, such as Claude Code or Codex. The same task might first be discussed in Claude Code, then coded in Codex, and finally reviewed in DeepSeek.

One step further is the swarm: a task is split across dozens or hundreds of agents working in parallel. Anthropic's [multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) and Manus's [Wide Research](https://manus.im/blog/manus-wide-research-solve-context-problem) are both of this form.

In this setting, context is no longer the private property of one agent. It is something that flows between agents. How to design cross-agent context has gone from a side issue to a precondition for the whole system working at all.

### 1.3 Research vehicle: the dsh-reference-anything plugin

I wrote a plugin called `dsh-reference-anything` for DeepSeek Harness (DeepSeek's official agent program, DSH below). Typing `@` in DSH's input box lets you reference conversations from elsewhere: sessions from local agents such as Claude Code and Codex, chat logs from web AI, or files in a cloud drive. The plugin first shows the model an excerpt, and when the model wants to see more, it can keep paging through the original via a tool called `reference`.

It corresponds to three real usage scenarios.

The first is people who don't use an ADE. Many people still work in a single harness, yet often need to "pick up where another agent's conversation left off". For example, a design is worked out in Claude Code and DeepSeek in DSH is asked to implement it, or a long discussion from web ChatGPT is brought into a local agent. [To add: 1-2 real examples from me or from users]

The second is people who use an ADE. An ADE solves "running multiple agents at once", but at handoff there is still no good answer to what to send, how much to send, and what to do after sending. Section 2.4 gives a source-code survey of four ADEs.

The third happens inside a single harness. DSH itself supports subagents and team collaboration. How subagents exchange information is essentially the same problem as cross-harness handoff, only the boundary changes from "between two programs" to "inside one process".

### 1.4 Context problems under horizontal scaling

My judgment is that a large part of the improvement in agent capability comes from the expansion of context, and the expansion goes in two directions. One is depth: a single window keeps getting longer, and compaction further extends the total amount that can be handled. The other is breadth: running multiple agents in parallel, each with its own window.

Prime Intellect's [On the Nature of the Swarm](https://www.primeintellect.ai/blog/on-the-nature-of-the-swarm) (2026-10) explains the horizontal side very clearly. The author argues that multi-agent is not a new scaling path, but a more structured way of spending inference compute. Its biggest gain is that total context capacity roughly becomes "one window per agent". The cost is also clear: when context moves from one agent to another, it must be compressed into a single message, which both costs tokens and loses information.

Under horizontal scaling, I think three problems arise that are not obvious with a single agent.

**First problem: the receiver must know "what exists" before it can read anything.** One line in the Prime Intellect article that I like is that files stored on disk "do nothing, just sit there". The next agent must first realize a file is relevant, then find it, then read it back. So the question a summary must answer changes from "what do I need to remember" to "what do I need to know exists". But the receiving agent does not know what it does not know. I call this cost the **awareness tax**: every design that has the receiver pull for itself must pay this tax first.

**Second problem: after the handoff, the source keeps changing.** The Prime Intellect author also mentions that stored files quietly go stale, but he considers this "not a real multi-agent problem" and sets it aside. My view is exactly the opposite: in a swarm, staleness is precisely a multi-agent problem. There are two reasons.

- Agents run in parallel. After A hands context to B, A itself keeps working. The user may also return to A's window, keep chatting, or change their mind.
- The author's own solution is "don't kill the subagent", so that later agents can go back and ask it. But once an agent is long-lived, its state will inevitably keep changing after you have read it.

> Staying alive makes follow-up questions possible, and also dooms the snapshot taken at handoff to go stale.

**Third problem: old information cannot be fully removed.** Even if the receiver later gets a correction, the stale value is already in its context, and in the earlier turns it may even have repeated the stale value itself. Cognitive science calls the interference of old memories with new ones proactive interference. The paper [Unable to Forget](https://arxiv.org/abs/2506.08184) finds that large models show the same phenomenon: when the same piece of information is updated repeatedly, the accuracy of retrieving the latest value keeps falling, and prompt changes alone can hardly fix it. Another paper, *Transformers Remember First, Forget Last* (arXiv 2603.00270), points to a similar conclusion. [To verify: I have only read the abstract of the latter]

Putting the three problems together: in a swarm, clinging to the content at handoff time sends the model off course, while expecting the model to notice gaps and discover updates on its own means paying the awareness tax.

### 1.5 Definition of Proactive Context Engineering

So I think context engineering needs to go one step further. I call it **Proactive Context Engineering**, defined in one sentence as:

> When the receiver does not know what it is missing, the system notices the gaps, the new information, and the people worth asking on its behalf, and proactively delivers them. What the receiver can recognize by itself is still left for it to pull.

"Proactive" here has two meanings. One is that the context itself is proactive: when the source changes, the system knows and tells the receiver at the right moment. The other is that the model is guided to be more proactive: once it knows where the updates and gaps are, it is willing, and able, to go find the answer itself at very low cost.

It needs to be distinguished from another concept. In the paper [Proactive Agent](https://arxiv.org/abs/2410.12361), it is the agent that is proactive and the target is the user. Here it is the infrastructure that is proactive and the target is the agent's context. The name also carries a pun: what it fights is precisely the proactive interference described above.

### 1.6 Motivation: failure cases in the plugin

This topic comes from a class of failures I repeatedly saw in plugin testing. I went through 84 test sessions from October to November 2026. The most typical case is: the plugin showed the model only the end of a conversation, the question needed earlier content, and the model did not go back to read the original, filling the gap with secondhand information.

The first example is "believing the paraphrase". I referenced a 10-message web DeepSeek conversation. The plugin showed only messages 7 to 10 and did not tell the model how many there were in total. I asked it to list, in order, every question the user had asked. The correct answer was 5, and the model listed only 3. It relied on a paraphrase of earlier content at the start of the reply in message 8, and that paraphrase was in fact the model's thinking process mixed into the body text.

> Secondhand information is more dangerous than a blank: as long as the visible part contains something that looks like a summary, the model will not go read the original.

The second example is "swapping the question". In a 16-message conversation, the plugin showed messages 10 to 16 and stated that there were 16 in total. I asked: what did message 3 and message 5 each ask to be done? The model did not go back to read. Instead it quietly interpreted "message 3" as "the 3rd user question", which let it answer from the visible part, and it even made up a set of message numbers. At the end of its answer it even wrote: "Do you need me to read that record separately to confirm?" It knew it could read, it just didn't.

The third example is even more telling. On the same day, with the same model, the same input and the same question, in another run the model first said "I need to read the earlier content", the first call was rejected because of wrong parameters, the second was corrected, and it finally answered correctly. Same input: once it read, once it didn't.

Among 10 natural questions that "need earlier content", the model went back to read only 6 times.

One thing must be stated honestly here. These failures happened on an old version of the plugin. On December 19, I re-ran each of the three cases 3 times on the current version with the same inputs. All 9 times the model went back to read the original and answered correctly, so the original behavior **did not reproduce**. But a new problem appeared in the "read" step itself: in 6 of the 9 runs the tool call had wrong parameters, and in one of them it failed 107 times in a row, burning about 4.2 million tokens. In other words, the step of "noticing something is missing" has improved a lot in the new version, while "successfully retrieving it" has become the new bottleneck.

On the same day, I hit another problem in my own workflow. After B referenced A, I went back to A's window and changed my mind, and B did not know. For this reason, the final project review round chose **stale-information interference**. There are three reasons:

- It really happened in my daily use;
- In multi-agent scenarios, it will certainly happen;
- However strong the model is, it cannot infer a change it did not observe, so the effect of the change can be measured cleanly.

The "retrieval" problem is recorded as a finding, not dropped. When the protocol was improved, the tool parameters were already flattened (Section 3.6), but the error rate after the change has not yet been measured. [TBD: whether the formal experiment should also count tool calls, errors, retries, and tokens for the original and new versions]

### 1.7 Design goals

Starting from the analysis above, I think a good proactive context design must do at least four things.

- **Fresh**: when the source has new information, it can promptly supplement the affected receivers, sending only the changes relevant to them. It corresponds to the problem of "the source keeps changing".
- **Discoverable**: guide the model to notice what it is missing, and let it retrieve it itself at a very low threshold. It corresponds to the awareness tax.
- **Editable**: context can be offloaded externally and precisely located, changes are expressed as "versions" and "diffs", and every push and read leaves a record. It is the foundation of the first two.
- **Economical**: it uses little context and has a high cache hit rate. This is a basic requirement of context engineering.

There is tension among these four. "Fresh" wants more pushing, while "Economical" wants less. "Editable" wants to be able to change at any time, while "Economical" requires appending only. The design below is an attempt to find a balance among these tensions.

---

## 2. Background and Related Work

### 2.1 The evolution of Context Engineering

Looking back at how context engineering has changed over these years, the core problem has kept moving.

- First came prompt engineering: how to write instructions well, for example giving a few few-shot examples or having the model do chain-of-thought.
- Next was RAG (Retrieval-Augmented Generation): retrieve material before asking the question and splice it into the prompt.
- Then long context: windows reached a million tokens, but people soon found that the fuller the window, the worse the results.
- After that came context engineering for agents: how to manage the window in long tasks, including compaction, trimming tool results, storing content on disk with only a pointer left, and loading it when needed.
- Then memory: how to carry over across sessions. In [The components of agent memory](https://www.anthropic.com/engineering/components-of-agent-memory), Anthropic warns that wrong notes will be "read and trusted" by later agents, so they should be checked against the raw records regularly.
- Most recently, multi-agent and handoff: how context flows between agents. Anthropic has subagents return only references. Amp first replaced compaction with Handoff, then in May 2026 removed Handoff and went back to "compaction, plus referencing the old conversation in the new one and reading it on demand". [To verify: add link to the Amp original]

There is a very clear trend along this line: **the power to choose information is moving from the sender to the receiver**. Cursor, Anthropic, and Claude Code are all betting in this direction. The November 2026 release notes of Claude Code say that files are no longer re-attached after compaction, because "Claude can read them again when it needs them". [To verify: add link] But none of them has published what fraction of the time the receiver actually goes back to read.

### 2.2 Research on Agent Handoff

In the second half of 2026, papers on handoff appeared in a cluster. But almost all of them use a closed-book setting: the receiver gets only the handoff material and cannot go back to the original.

- [*When "Must" Becomes "Maybe"*](https://arxiv.org/abs/2608.24569) finds that "must stop" conditions set upstream are largely lost after handoff. When the conditions are written into four fixed fields (stop state, preconditions, owner, fallback), the rate of performing forbidden actions drops from 85.2% to 0%.
- [HSC-Bench](https://arxiv.org/abs/2610.36523) finds that handing over only the last few turns of conversation verbatim preserves only 12.6% of the key evidence, while a structured state description preserves 93.0%.

These works answer "what should the handoff material say", but not two other questions: when the receiver can look up the original, will it? And what should be done when the source changes after the handoff? This is exactly the place this article tries to fill.

### 2.3 Versioned context and Context as File

Three more works are closely related to the later design.

[Git Context Controller](https://arxiv.org/abs/2508.00031) uses git-like commit, branch, and merge commands to organize a single agent's memory into a versioned file system. [To verify: I have only read the abstract]

[Context Language Models](https://arxiv.org/abs/2609.37725) goes more radically: it turns the model's entire context into a file and lets the model freely rewrite it with Bash or Python. On the retrieval task BrowseComp-Plus, Qwen3.6-27B reaches 59.4% under a 32K window limit, 11.4% relatively higher than the common "write a summary" approach. To keep this free rewriting from being too expensive, the authors also built an inference-side trick called Suffix Cache Reuse: after an edit, the tokens that were not deleted directly reuse the old cache. The paper also admits that these old caches still "remember" the deleted content.

[LayerFS](https://github.com/Ephemeral-AI-Lab/layerfs) is a layered file system designed for agents. Each agent writes into its own private overlay. When deleting, it writes a whiteout record that masks the lower layer instead of erasing it. Storage is chunked by content (FastCDC) and deduplicated. When an agent creates a workspace, it pins the branch's snapshot at that moment, and during its work it cannot see others' commits and receives no notification. Committing is an explicit operation, and at commit time it checks whether the branch head has moved. If the head has not moved, it publishes directly. If it has, it does a three-way merge of the base version, its own version, and the other party's version: a file changed by only one side takes the changed side; if both sides changed the same text file with non-overlapping changes, it merges by line; for files whose path matches a `.lww` rule, the one with the later modification time wins; if the changes overlap, or one side deleted while the other modified, the commit is rejected, the conflicting paths and fragments are returned to the committer, and nothing is published. It has no push mechanism, and synchronization happens only at the moment of commit. [Based on the version 2.0.0 docs `docs/architecture/flows/commit.md` and `docs/architecture/core/compare-and-merge/merge.md`, read on 2026-12-20]

Two other kinds of engineering systems handle the same problem as the lockfile later in this article: what downstream relies on has changed upstream.

- **[Jujutsu](https://github.com/jj-vcs/jj) (jj).** This is a git-compatible version control tool. It distinguishes two kinds of ID: the change ID follows the change itself, and the commit ID follows each specific snapshot. When upstream changes, jj automatically rebases all descendants. Merge conflicts are first-class objects in jj, which can be committed first and resolved later.
- **Lockfile-style tools.** Lockfiles in build and data tools, such as `dvc.lock` in [DVC](https://github.com/iterative/dvc) and `flake.lock` in [Nix](https://github.com/NixOS/nix), record the exact version of each dependency at that time. When upstream moves, the tool can work out which artifacts are stale.
- **Incremental computation frameworks.** Frameworks like [Salsa](https://github.com/salsa-rs/salsa) maintain a dependency graph and revision numbers. When upstream changes but the downstream computation result does not, the change stops propagating down. This is called early cutoff.

[To verify: for the three kinds above I have only read the READMEs and documentation overviews]

The similarities and differences between these works and this article's plan are discussed in Section 3.9.

### 2.4 Handoff mechanisms in existing ADEs

In December 2026, I read the latest source code of four ADEs, Paseo, herdr, T3 Code, and Orca, to see what they actually send at handoff.

- Paseo sends the last 80 lines of the timeline, provides no read-back tool, and writes only one sentence: "earlier history omitted".
- herdr does not pass the conversation. It reads the other party's terminal directly. When that cannot be read in full, it asks the other party to write the content into a file and return only the path.
- T3 Code does it in the most detail: it picks content by priority, says what was omitted and attaches their numbers, provides a dedicated read-back tool, and also supports "only add what is new since last time".
- Orca has two modes: one gives the latest state plus the path of a record file, and the other requires the receiver to read the full record first.

After reading them, I noticed three things. First, everyone checks "was it delivered", and no one checks "was it used". Second, the explanatory text next to the pointer actually discourages the model from going back to read, for example "retrieve only when needed" and "read only the parts needed to fill in missing details". Third, T3 Code's user documentation itself admits this problem:

> Still, repeat any critical constraint in your next message if you want to be sure.

### 2.5 Evolution of the reference tool interface

This section reviews the call structure behind `@` references: what the model sees at the moment the user types `@`, and afterwards through which tools and with which parameters it retrieves more content. Along the way, three things changed at the same time: how much content is injected at `@`, what the model uses to locate content, and how many tools the model faces. For each step I state clearly what problem I met, what judgment I made, and what the result was.

```mermaid
timeline
    title Evolution of the @ reference call structure (2026)
    Aug 16 : Whole-conversation injection, with two tools : Same day changed to preview plus paging backward
    Mid to late Aug : Attachment tool added, three in total : Web AI, cloud drive, and local agents share one uri
    Oct 18 : Local agents get their own locator parameters : Search and image-viewing tools added
    Oct 19 to 30 : Unified paging contract ref → revision + items + next : Tools grow to seven
    Nov 14 : Seven first merged into four, then into a single reference
    Dec 19 : Re-run finds wrong parameters, cost shifts to the retrieval step
```

**Whole-conversation injection (2026-08-16).** The first version had two channels. When the user typed `@` on a conversation, the plugin put the whole conversation, as one block of "untrusted background material", into the context at pre-step (the moment before each request is sent, when a plugin can append content to the context). If the byte budget was exceeded, content was cut from the front. If the model wanted to look for things itself, there were two tools, `reference_list` and `reference_read`, which pointed to a conversation with a `uri`. That same day I checked against how Codex references ChatGPT conversations and found two problems, both about "what the model can see". First, the injected block had no uri, so once the content was truncated, the model had no credential to ask for the rest. Second, the turns that were cut left no trace anywhere the model could see. The model saw an excerpt without knowing it was an excerpt.

**Preview plus an exit (same day).** My judgment was that injected content should not pretend to be complete, and should leave the model an exit. So `@` injected only the last 10 turns, and stated the uri, the total number of turns, which turns were shown, and whether there was anything before them. `reference_read` gained two parameters, `limit` and `before`, for paging backward. Turn numbers count from the earliest turn, so when the conversation grows longer the old numbers remain valid. This is a stateless coordinate, the same idea as DSH's built-in read tool. The structure of "preview plus on-demand retrieval" has been kept from then until today.

**More sources, messier parameters (2026-08 to 2026-10).** Next, web AI, cloud drive, and local agents were connected. Web conversations come with attachments, so a third tool, `reference_attachment_read`, appeared. With the 0.5.0 release in October, local agents got their own set of locator parameters: source format, file path, session number, and a version number revision, numbered from 1, with two read modes, "body" and "tool records". Search and image-viewing tools were also added. The problem was that `reference_read` housed two protocols in one tool: local agents were located by path and read from front to back, while other sources used uri and read from newest to oldest. The tool description had to include a sentence saying "local references do not accept uri, cursor, before, and detail". The parameter documentation itself became a burden the model had to read every time.

**Unified paging contract (2026-10-19 to 2026-10-30).** This time I did not start coding right away, but first surveyed DSH's official `@session` and `@file`. The official `@session` also injects at pre-step, but keeps only two fields, role and body. `@file` inserts only a path, and the model has to read the body itself with read plus offset. After comparing, I counted a string of burdens in my own return results: the same body was stored twice in the return value; every page repeated the tool usage; the fields for "which items are shown", "is there anything before", and "where the next page starts" overlapped in meaning; body text cut by the budget could not be reached by reading the "next page"; and starting points counted from 0 in some places and from 1 in others. The new contract can be summarized in one line: `ref → revision + items + next`. The body appears only once, preview and continued reading use the same item structure, and `next` is a ready-made position that the model copies back as is, with no calculation of its own. On a synthetic sample with only two messages, the preview dropped from 1,738 bytes to 610 bytes, and the read result from 2,859 bytes to 296 bytes. But this sample is dominated by fixed overhead and cannot represent long conversations. The budget also changed: once, two references added up to nearly 160 KB while only about 27 KB was left in the window. So the budget cannot be computed per reference. All `@` in one send share a 16 KiB preview quota, and when things don't fit, only "where to find it" is given, with no body text stuffed in. The cost was more tools: local agents had four (list, read, search, view image), and other sources had three more, seven in total.

**Merging into one tool (2026-11-14).** The seven tools were first merged into four in the workspace, and merged into one on November 14. This merge had to solve two problems. First, each new source added another set of tools and descriptions, so the prompt bloated with the number of sources. Second, the version number was a required parameter for reading and searching, and if the `@`-referenced conversation was still in progress, every new message made the version number in the model's hands stale. The new tool's signature is one line:

```ts
reference({ source, id?, op: 'list' | 'search' | 'read', args? })
```

Around it, I made several decisions.

- `source` takes only the plugin category (local, web, cloud drive, or the name of a third-party plugin), and is the only routing key. Which specific agent or website it is gets encoded into `id`. This step is the same thing as making sources pluggable, detailed in One more thing at the end of the article.
- `id` is long-term stable. It is generated by the plugin with a reversible plaintext encoding and no mapping table is maintained, so after a restart, `@` references in history can still be read.
- The version number is taken out of the parameters and hidden in `next` and in the position credentials of search hits. Reading from the start never fails because of the version. Only when continuing from an old position does the model receive a "the source has changed" error, along with an instruction to read again from the start. This article changes that in Section 3.4 to no error: continue reading against the current version, and note the version in the result.
- Attachments and images no longer have dedicated tools and are instead child items of an object: first list them with `list`, then read them with `read` plus `as: "image"` or `as: "file"`.
- Reading body text recognizes only the user's `@` authorization, with one exception: local sessions in the same working directory as the current session. Sessions the model lists by itself show only titles, and to read the body it has to ask the user to `@`. In Section 3.3.3 this article generalizes this exception into world authorization: sessions within the same project can be read without `@`, and `@` is only responsible for putting content into the context.

One of the acceptance criteria is: after registering three more third-party sources, the length of the tool description stays unchanged. Since the version number was added in October, the plugin has been able to detect "the source changed". After the merge, this no longer interrupts reading from the start, but it still fires only when the model actively goes to read.

**The cost of merging (2026-12-19).** With one tool taking three operations, the parameters became "top-level fields plus a nested `args`". In the re-run mentioned in Section 1.6, the parameter errors were almost all the same: when paging, putting `id`, `op`, and `next` all into `args`, or putting `source` into `args`. The likely cause is that the tool description says "copy next into args.next" while `id` and `op` are at the top level, so the model cannot tell which field goes at which level. [To verify: this is a root-cause candidate, and I have not re-tested after changing the description]

Looking back, three things changed along this line. What is injected at `@` went from the whole conversation to a budgeted preview. How the model locates content went from a uri plus self-computed paging coordinates to a stable id plus a `next` copied as is. The tools the model faces went from 2 up to 7, then back down to 1. The direction never changed: at the moment of `@`, push a snapshot, and everything afterwards is pulled by the model itself. The tools became more unified and the threshold for pulling kept falling, but changes to the source after that still wait for the model to think of reading. This is exactly the other half this article sets out to fill.

---

## 3. Method

This section first defines the problem, then explains why the problem needs an intermediate layer that contains no model, and then gives the overall architecture. Sections 3.4 to 3.7 take up the four properties raised in Section 1.7 in turn, Section 3.8 analyzes the failure modes specific to multiple agents referencing each other, Section 3.9 compares with related work, and Section 3.10 describes the implementation in the plugin.

The whole paper uses one running example. In Claude Code you discuss a project budget with Agent A and settle on a cap of 50,000. Then in DSH you have Agent B `@` that conversation and continue with an execution plan. After a while you go back to A's window and say "change the budget to 80,000". The question is how B can learn about this.

### 3.1 Problem definition

The conversation being referenced is called the source; in the example it is A. A source can be another agent's session, or a web AI chat log, or a file in a cloud drive. The agent that references a source and keeps working is called the reader; in the example it is B. The set of A's messages that B has actually seen is called the read set. It includes both the part previewed to B at `@` time and the part B later opened and read on its own.

Not every change in the source concerns the reader. Only two kinds of change need to reach B. One is when A modifies something B has read. The other is when a new correction or veto from the user appears in A. This kind of information is not in any message B has read, yet B has no way to guess it. In the example, "change the budget to 80,000" is the latter. If A just goes on to discuss some other topic, the change is irrelevant to B and should not disturb it.

The design is limited by three hard constraints. First, content that has entered the context cannot be taken back. Once a piece of content is in the model's context, every later token's computation has already "seen" it. It is like a sentence already written in meeting minutes: you cannot tear out that page, you can only add a correction afterwards. Second, the cache only recognizes the beginning. The model provider's prefix cache reuses only a beginning that is byte-for-byte identical to the previous request. It is like reciting a text from memory: change one word in the middle and you must relearn everything after it, so the earlier the change, the higher the cost. Third, the plugin can only append. The requests DSH sends to the model are read-only to the plugin, and the plugin can only add content after them at designated positions.

Under this problem definition, each of the four properties from Section 1.7 corresponds to a testable criterion. Timeliness requires that relevant changes arrive before B's next answer, and that irrelevant changes add not a single word. Discoverability requires that B can get what it needs with few detours, without first realizing that "something might be missing". Editability requires that every piece of foreign content in B's context can say which session, which message and which version it came from, and can be restored afterwards. Economy requires that the number of cache-missing tokens spent to get an answer right be as small as possible.

The four criteria are finally combined into one number: the cache-missing input tokens consumed per correctly answered question. It has three parts: the content the plugin pushes, the content the model reads back by itself, and the loss from answering wrongly because something that should have been read was not. Once accuracy drops, the tokens saved do not count as a gain.

### 3.2 Why an intermediate layer is necessary

The most natural objection is that no dedicated infrastructure layer is needed: it seems enough to have A send B a message at the right moment, or to have B ask A when it is unsure. This section shows that this route cannot work in principle, and that the version of it that can work is in fact the approach of this paper. The whole argument depends on a single fact: reading is silent. When B reads A, nothing is left in A's log, and A does not know that B has read it.

Start with an everyday scene. Wang is going to Tokyo and has three assistants open at once: Assistant A books flights, Assistant B books the hotel, and Assistant C plans the itinerary and budget. He first agrees with Assistant A on May 1 to 5, two people, a budget of 10,000, and then lets Assistant B and Assistant C start work by consulting Assistant A's conversation. After a while he goes back to Assistant A and says he has to work overtime on the 1st, so change it to May 3 to 7. Assistant A rebooks the flights right away, but Assistant B still books the hotel for May 1 to 5, and Assistant C's itinerary also stays on the old dates. Wang will not find out until the hotel confirmation arrives. Having Assistant A send messages to Assistant B and Assistant C looks simplest, but it is blocked at every turn. Assistant A does not know that Assistant B and Assistant C have read its conversation. Assistant A then compared a dozen flights and chose seats, and it cannot tell which of these changes matter for booking the hotel. With more assistants, the messages they send each other drown every assistant. And Assistant A's task is booking flights; notifying others after a change is not something it would naturally do. Starting from the fact that reading is silent, we can make these points more rigorous.

Four conclusions follow. First, no party can judge who a change is relevant to. Making that judgment requires knowing both what changed in A and what B depends on, but A knows only the former and B only the latter, like two people each holding half of a treasure map. This is not a question of how smart the model is. The information is simply not in its hands, and no model, however strong, can infer an event it cannot observe.

Second, B cannot ask at exactly the moment after A changes. Whether B asks can only be decided from what B itself sees, and A's change is not in it, so B is equally likely to ask whether or not A has changed. If it asks often, most of the cost is wasted. If it asks rarely, it misses the cases where something really changed. The only way out is for someone to tell B at least "what you read has changed". That sentence is the minimal form of a push. The awareness tax can be explained here too: it is the part of the cost B spends on extra questions just to avoid missing something, because it cannot see changes.

Third, if you do not know who has read, you can only broadcast. For A to miss no reader, it can only notify every possible reader on every change. As agents multiply, the message volume grows with the square of their number, and every agent that receives a message must spend a model call judging whether it is relevant. To avoid broadcasting, B would have to tell A on every read, and A would then keep a "who read what of mine" ledger in its own context. That ledger would be squeezed out when A compacts its context, and would be muddled by old and new information. It is in effect using a model to simulate an intermediate layer, and simulating it worse.

Finally, the more steps are handed to the model, the easier the chain breaks. A correction must pass in turn through six steps: discovering the change, finding the readers, judging relevance, writing the correction, delivering it, and the recipient using the new value. In the messaging approach every step depends on the model, any step that fails makes the whole chain fail, and the overall success rate is the product of the per-step success rates. The intermediate layer replaces the first five steps with deterministic code, leaving only the last step dependent on the model. So as long as the step "the recipient uses the new value" is no worse than it is with messaging, the whole is no worse. This is the only premise in the whole argument that needs experimental confirmation, and it corresponds to the first research question in Section 4.1.

Beyond this, there are five situations in which a message cannot be sent at all. The source may be a web chat log or a cloud drive file rather than an agent; the source agent may already have finished; there is no message channel between Claude Code and DSH; DSH's `send_message` works only within the same subagent tree and reports an error across trees; and A may not know it is being referenced at all, because `@` is a unilateral action by B.

This problem has a long-standing precedent in computer architecture. Each core of a multicore CPU has its own cache holding copies of shared memory. When one core overwrites memory, the copies held by the other cores become stale. The conclusion in architecture is that coherence must be maintained uniformly by the system layer, and one cannot count on each program to notify the others. Table 3.1 lists the correspondence between the two.

*Table 3.1　Correspondence between multicore cache coherence and multi-agent context*

| Multicore CPU | Multiple agents | Mechanism in this paper |
| --- | --- | --- |
| Shared memory | Session logs of the sources | A source is a file |
| Each core's private cache | The reader's context window | Append-only log |
| Directory protocol, recording who holds which copy | Read-set ledger, recording who read which messages of whom | Section 3.4 |
| Invalidation protocol, only notifying that a copy is stale | Push only the sentence "what you read has changed" | Notice, Section 3.5 |
| Update protocol, sending the new value directly | Push per-message differences | Diff, Section 3.5 |
| Validation before commit | Check versions before handing in the answer | Verify, Section 3.5 |

There is also one key difference between the two, and it happens to be the technical difficulty of this paper. Stale data in a CPU cache can really be invalidated, but stale tokens in a model's context cannot be deleted. So the only option is to append a correction afterwards, and to really rewrite only when the context is compacted.

This does not mean messages are useless. Asking about intent and reasons, negotiating the division of work, and passing along ideas not yet written down can only be done by messages. The division of labor is that the intermediate layer synchronizes facts that have been written down, and messages communicate intentions that have not. A sensible order is for the intermediate layer to first push where something changed, and then for B to ask why it changed.

The argument above also leaves three things unproven. After a push the model does not necessarily use the new value, because old information interferes with new information. What B has read is not exactly what B depends on, so the relevance judgment will have misses and false alarms. And most pushed content misses the cache, so whether it ends up cheaper needs to be measured. All three are tested by the experiments in Section 4.

### 3.3 Overall architecture

#### 3.3.1 Design principles

The three hard constraints together yield the basic principle of this paper. The source is the "file", and the reader's context is just a diary that is only written forward, recording what it has seen and which corrections it has received.

Since what is written cannot be deleted, "forgetting" can only happen at three moments, and DSH happens to leave a plugin interface for each (Figure 3.1). At handoff, the plugin uses `agent/pre-step` to append a budgeted reference preview before each step's request is sent, and at the same time records which messages B has seen, aiming to keep stale values and irrelevant content out as much as possible. During work, the plugin only appends corrections at the end. Notices and content are appended to the message stream as structured events, without changing the system prompt. `agent/turn-stopping` fires when a turn is about to end, and can use `agent.steer()` to make the turn take one more step, which suits the pre-answer check. At compaction, the plugin uses a custom compaction engine to rewrite only the "generate the summary" step, replacing the old snapshot with the latest version and attaching the reference manifest, and the stale values truly leave the context only at this moment.

*Figure 3.1　The three moments of forgetting*

```mermaid
flowchart LR
  H["At handoff<br/>agent/pre-step"] --> W["During work<br/>append events at the end · turn-stopping"] --> C["At compaction<br/>summarize()"]
  H -.- H1["Inject a budgeted preview<br/>record into the read set"]
  W -.- W1["Notice / Diff appended at the end<br/>Verify pre-answer check"]
  C -.- C1["Effective view + reference manifest<br/>stale values truly leave the context"]
```

#### 3.3.2 Layered context model

LayerFS is a file system designed for multiple agents modifying the same project at once, and its approach can be understood through transparencies. At the very bottom is a fixed base sheet. Each agent lays its own transparency over it and writes on the transparency. To remove a character on the base sheet, you do not erase the base sheet, but paste a whiteout on the transparency. At finalization, the transparency is merged into the base sheet, and a blank transparency replaces it.

Under the three hard constraints, reader B's context naturally has this structure. Table 3.2 lists the correspondence.

*Table 3.2　Correspondence between transparencies, LayerFS and the reader's context*

| Transparency | LayerFS | Reader B's context |
| --- | --- | --- |
| Fixed base sheet | Immutable layer | The beginning after the last compaction, i.e. the summary and reference manifest, which is the cached part |
| Transparency laid on top | Private overlay layer | The conversation, references and corrections appended since the last compaction |
| Pasted whiteout | whiteout | The minus lines in a correction diff, i.e. voided stale values |
| Upper layer covers lower layer | New records shadow old records | For the same message, the last version to appear prevails |
| Finalization | Commit | Compaction; voided stale values are no longer written into the new beginning |
| Check before finalizing | Version check at commit | Before handing in the answer, check that what was read is up to date |
| Page number | Content address | Message fingerprint computed from content |
| Photocopying is free | fork does not copy data | Multiple readers see byte-identical source snapshots and share the cache |

*Figure 3.2　Layering and compaction of the reader's context*

```mermaid
flowchart LR
  S["Tool description<br/>reference (usage notes written only here)"] --> L6["Base layer (layer 6)<br/>Summary + reference manifest"]
  L6 --> OV["Overlay layer<br/>Conversation · reference preview · diff · void marker"]
  OV --> P{"Token pressure"}
  P -- Below threshold, keep appending --> OV
  P -- Over threshold --> CM["Compaction = commit"]
  CM --> L7["New base layer (layer 7)<br/>Latest snapshot, voided values no longer written"]
  L7 --> OV2["Empty overlay layer"]
  subgraph Cached prefix
    S
    L6
  end
```

This correspondence turns "append normally, rewrite at compaction" from a reluctant compromise into a structure with explicit read rules. The analogy does not fit perfectly in three places, however. A whiteout on a transparency makes the characters underneath disappear, but the model can still see the old tokens, so the void marker is only a reminder, and whether it can suppress the stale value needs to be answered by experiment. A conflict in a file system is two people changing the same file, while a conflict in context is two sentences that contradict each other in meaning, and the two are different in nature. LayerFS can only be pulled by the user, and active pushing is the part this paper adds on top of it.

#### 3.3.3 Shared archive layer

Prime Intellect divides multi-agent systems into two forms, tree and swarm. In a tree, one root agent dispatches tasks and all conversation is relayed through the root, whose context is quickly filled up. A swarm has no root; peers collaborate directly in a shared world, roles form naturally, and the network may also contain local trees. This paper adopts the mesh view.

In such a mesh, the plugin plays a role like an archive. It numbers every session in the world, builds an index, and records versions and borrowing records, and it notifies a reader when an archive the reader has borrowed is updated. It does not dispatch tasks, does not write on behalf of any agent, and does not call a model on the critical path. The plugin must not orchestrate tasks because it would then become that root that gets filled up. The archive also takes on the job of controlling injection volume, deciding how much content to give a reader at a time and in what byte order.

The mesh structure does not mean there is a single context jointly maintained by multiple agents. Each session's context is written only by itself, and what is called sharing is in fact a set of one-way read relations. Agent A reads Agent B, Agent B reads Agent C, and even A and B reading each other are all like this. As long as each read relation keeps up with its upstream, the whole network stays consistent, so a one-way propagation mechanism can be used directly in a mesh swarm without another protocol. Only two kinds of situation are truly outside the scope of this paper. One is when different sessions say different things about the same matter, for example Agent A says 1994 and Agent C says 2004. This is not a write conflict but a semantic contradiction. The plugin delivers both and marks each one's source, version and speaker, leaving the reader or the user to decide, and the plugin does not judge who is right. The other is shared state outside sessions, for example several agents modifying the same code file at the same time. That is a file system problem, the domain of work like LayerFS.

The scope of the world has been settled as centered on the project directory, with manual additions and removals allowed. Local sessions under the same project directory join automatically, web chats and cloud drive files can be pulled in manually, and any session can be removed, after which it can no longer be read and content read earlier no longer receives update pushes. Every read still checks the source switch and the allowed directories.

The world is also the boundary of authorization (decided 2026-12-21). This borrows from Orca's approach: reads are open within the scope, and writes are fenced by ownership. Sessions inside the world can be listed, searched and read without `@`; `@` only means putting the content into the current context. Objects outside the world still require the user's `@`, as a one-time authorization for this session. Other worktrees of the same repository belong to the same world. A subagent is in the same world as its parent session and no longer needs to inherit authorization along the parent-child tree, which is consistent with the mesh view. The cost is that an injection in the content being read can induce the reader to read other sessions in the world. The mitigations are that the world is limited to this project, the plugin is read-only, content carries an untrusted marker, every read is recorded in the ledger for audit, and `access: mention` is kept to return to the behavior of honoring only `@`. The plugin still defaults to `mention`, to be decided before launch; the evaluation uses `world` throughout.

Following the principle of "bottom layers read-only, write operations externalized", the plugin is divided into four layers (Figure 3.3). The core index layer handles numbering, versions and reading, and is the existing plugin. The real-time coherence layer handles borrowing records, change detection, pushing corrections, the pre-answer check and the compaction engine. The routing layer provides the world directory, listing which sessions exist with their titles and latest summaries, so that the reader itself judges which may be relevant, and the plugin does not score them for it. These two layers write only to the reader's own context. The execution layer asks the original author questions on the reader's behalf, derives new agents from a given layer, and modifies shared files. It writes into others' contexts, so it is made a separate plugin with separate authorization and is outside the scope of this paper. The same core has two exits. Inside DSH, the plugin receives session updates in real time and can push actively. When provided to Claude Code and Codex through MCP, there is no reliable push channel, so the model instead calls the two operations `check` and `diff` to query by itself.

*Figure 3.3　Overall architecture*

```mermaid
flowchart TB
  subgraph World["World: project directory + manual add/remove"]
    CC["Claude Code session"]
    CX["Codex session"]
    DT["DSH session and subagent tree"]
    WC["Web AI conversation"]
    CD["Cloud drive file"]
  end
  subgraph Plugin["dsh-reference-anything: shared archive layer"]
    direction TB
    CORE["Core index layer (read-only)<br/>stable address · object address · version · reference reading"]
    LIVE["Real-time coherence layer<br/>read-set ledger · change detection · Notice / Diff · Verify · compaction engine"]
    ROUTE["Routing layer<br/>world directory · session summaries"]
    CORE --> LIVE --> ROUTE
  end
  World -- "Logs (read-only)" --> CORE
  ROUTE --> DSHX["DSH plugin exit<br/>pre-step · event append · turn-stopping · compaction engine"]
  ROUTE --> MCPX["MCP exit<br/>reference check / diff"]
  DSHX --> R1["Reader in DSH"]
  MCPX --> R2["Reader in Claude Code / Codex"]
  EXEC["Execution layer (separate plugin, separately authorized)<br/>ask the original author · fork from a layer · shared blackboard"] -.-> Plugin
```

This architecture also brings two observations. First, a session has three views at once: the complete append-only log, the window the agent itself currently sees, and the external view for others to read. When B reads A, it reads the log and not A's window, so A compacting its own context does not invalidate the references B holds. Second, compaction and handoff are in fact the same thing. The "summary, reference manifest and source address" that A produces when compacting is exactly the "summary plus pointers" that handoff needs, so when B `@`s A it can by default first get A's latest-layer summary as an overview, and read the body on demand.

#### 3.3.4 Mapping properties to mechanisms

Editability answers where each piece of content came from, which version it belongs to, and how to compare old and new, relying on message fingerprints, borrowing records, provenance tags and a git-like representation of changes (Section 3.4). Timeliness answers what changed, who it is relevant to, and how to deliver it, relying on two change-detection channels, relevance judgment based on structure and dependency declarations, delivery timing centered on the pre-answer check, and pushing by change type (Section 3.5). Discoverability answers how the reader finds a gap and retrieves it cheaply, relying on the three-part preview, on-demand close reading, and tolerance of parameter errors (Section 3.6). Economy answers how to spend fewer cache-missing tokens, relying on block-aligned previews, cache rules, and compaction as rebase (Section 3.7).

Section 1.7 pointed out that there are tensions among the four properties, and this architecture resolves them as follows. Timeliness wants more pushing and economy wants less, so the plugin pushes only changes that have a dependency relationship with B's conclusions, picks the shortest push form, and leaves most changes to be checked once before the answer is handed in. Editability wants modification at any time and economy requires append-only, so every modification is expressed as a correction at the end, and the real rewrite is left to one pass at compaction. Editability is the foundation of the other three properties, so we discuss it first.

### 3.4 Editability

The first step of editability is to compute a fingerprint for each message. A fingerprint is a short identifier computed from the message content: the same content gives the same fingerprint, and changing one character changes it. Information unrelated to content, such as timestamps and random IDs, does not take part in the computation, or the same sentence would get different fingerprints.

A session's version number is simply its message count. The session log is only appended to, so "the first n messages" is itself a complete historical version, written `cid@n`. The version number also carries a prefix hash, computed from the concatenated fingerprints of the first n messages, to detect rewrites in the middle. When a rewrite really occurs, the event carries `"rewritten":true`.

This has two benefits. First, the same version has the same number for all readers, and there is no need for each reader to invent its own v1, v2. Second, to compare old and new versions, first compare counts and then compare fingerprints one by one. A single item over 128 KB, such as a long tool output or a cloud drive document, is further cut by content into blocks of 8 to 32 KB, each with its own fingerprint, so comparison can be precise down to the block.

The plugin's current version number is a single fingerprint computed for the whole session. It can only answer "did it change", not "which message changed", and to know that it must re-parse and compare message by message. After switching to per-message fingerprints, the borrowing record stores fingerprints rather than positions, so even if A inserts a message in the middle the record is not disturbed. Comparing two versions only requires comparing two strings of fingerprints. The same message is rendered to exactly the same bytes every time, which lets multiple readers share the cache. The model still sees numbers like "message 14", and the fingerprint lives only in metadata and takes no model tokens.

The plugin maintains a borrowing record for each reader, the read-set ledger, recording which source was read, the version at the time, which messages were read, and whether they were read through the preview or by the reader's own paging. All the raw evidence for this ledger is in B's own session log. Messages injected at `@` time carry metadata, and the result of every `reference` call by B also carries the version and numbers, so the ledger can be recomputed from B's log at any time, in the same way the plugin currently restores authorization. This property matters: it guarantees that when DSH replays a session, the ledger and everything derived from it can be restored exactly.

When multiple agents reference each other, recording only "B read A" is not enough. Suppose C reads B, and B's context embeds a stale piece of A's content. For this reason every block of content the plugin injects carries a provenance tag stating which session, which message and which version it came from, whether the user or the assistant said it, and whether it is trusted. Each message B writes also records a derivation link stating which of the content B had previously read it derives from. This notation is coarse: content that was read but not used is also counted as a dependency, which produces some false alarms, and the false-alarm rate is measured offline in Section 4.5.

The initial implementation was called "basis fingerprint": combine the fingerprints of the records each of B's messages is based on into one fingerprint, so that when A changes, the fingerprint changes. This scheme never triggered once on a real host. The reason is that A's corrections are appended: the user says "change it to 80,000" at message 22, while messages 3 and 9, which B's basis rests on, are not changed by a single character, so the fingerprint naturally does not change (Section 4.8).

The corrected structure is called the **context lockfile**, a name borrowed from the lockfiles of build tools (Section 2.3). It has three parts:

- **The ledger is the lockfile.** For each reader and each source, the ledger records two things: the pinned version `pin`, and the version `told` that the reader was told at the last push.
- **Provenance rows carry the pin.** Every record B writes states which version of which object it is based on, for example `B#3 ← A@21`.
- **Look up from downstream.** Before each step of C, the plugin looks up along the dependency closure: the record of B that C has read is based on A@21, and A is now A@23, so this interval is classified using the same relevance rules as in Section 3.5. The lookup depth is at most 3 layers, with cycle protection.

When C can read A, the event tells it which basis moved, from which version to which version, and where to read next:

```text
{"type":"update","ref":"p2m8c4ra","basis_changed":[3],
 "basis":[{"ref":"p2m8c4ra#3","from":"k7f3q9xm@21","to":"k7f3q9xm@23","added":[{"n":22,"role":"user"}]}],
 "next":{"op":"diff","ref":"k7f3q9xm","from":21,"to":23}}
```

When C has no permission to read A (see Section 3.8), the event writes only `basis_changed` and `"access":"none"`.

Like jj, this structure makes the version belong to the object itself, so downstream automatically learns that upstream moved. The difference is that the plugin does not rebase for the reader, because reasoning cannot be merged line by line the way text can. The plugin only sends a notice and attaches one precise `next`, and the reader re-derives by itself. That is, propagation = notice + a precise next step; attaching the content along with it is only an optional optimization, and whether it is worthwhile is decided by the controlled experiment comparing Notice and Diff.

One more point: the context of a single agent has only that agent as its writer, and writes proceed in order, so the concurrent write conflicts of LayerFS do not arise. Only two things are borrowed from LayerFS: pinning snapshots, and checking at commit.

For references to pass between multiple sessions, the same object must have the same name in every session. The plugin assigns each conversation a global ID (cid): the SHA-256 of the source category plus the object's own identity (such as a Codex session id or a web conversation's conversationId), truncated to the first 8 characters in Crockford base32, for example `k7f3q9xm`. It is deterministic, so any process computes the same value, no registry is needed, and it does not change when the file is moved or renamed. When two members of the world share the same first 8 characters, both are deterministically extended to 10. A record is written `k7f3q9xm#14`, a version `k7f3q9xm@15`, and a range `k7f3q9xm#20-23`, and a session is told its own ID at the first injection. The `[k7f3q9xm#14]` that B writes still points to the same record when it reaches C, and the provenance tag also writes this ID directly. The ID answers only "who is this"; it is not a credential for reading, and whether it can be read is still decided by the world and the source switches. It replaces the earlier practice where each reader assigned its own codes A, B to sources, codes that were not shared between sessions.

A reference is naturally like a code repository. Each version of A is like a commit, and what B holds is stuck at one commit, so the git semantics familiar to programmers can be borrowed directly. "You read version 12 of A, and A is now at version 15" corresponds to `git status`, "one of the messages you read has changed" corresponds to `git diff --stat`, and listing the old-versus-new differences message by message corresponds to `git diff`. The plugin adds two operations, `check` and `diff`, to the `reference` tool, so there is still only one tool. The correction pushed to B takes the following form.

```text
<reference-event>
{"type":"update","ref":"k7f3q9xm","from":12,"to":15,"complete":true,"read_changed":[14]}
diff --reference k7f3q9xm@12 k7f3q9xm@15
@@ #14 user @@
-Budget cap: 50,000
+Budget cap: 80,000
</reference-event>
```

The first line of the event is a JSON header that states only objective facts: which object, from which version to which version, which of the messages B has read changed, which were added, and whether the event already contains all the changes. After it comes a unified diff. The event makes no semantic judgment, does not say which message supersedes which, and contains no natural-language guidance. Rules such as "minus lines are no longer valid, the higher version prevails, and when complete is true there is no need to read back" are written only once, in the `reference` tool description. All model-visible text generated by the plugin is in English, and the source body is not translated.

There are three reasons for choosing the diff format. The model has seen a great many diffs in code corpora, so no extra explanation is needed. Minus and plus lines side by side exactly express "the old value is still there but has been voided", which corresponds to what Manus calls "Keep the Wrong Stuff In": only if the mistake stays in the context does the model know to avoid it. And each change carries a position, so it can be aligned with the borrowing record. The risk is that in plain text the model might misread a minus line as the new value, and Section 4.3 sets up a dedicated group of experiments to test this.

This paper does not adopt the approach of directly replacing old content, for two reasons. Replacing content in the middle invalidates all the cache after it. And B may already have restated "50,000" in its own answers, so replacing only A's passage would leave B's context contradicting itself.

Editability also concerns the reading process itself. The plugin's current rule is that if A gains another message while B is halfway through paging, it reports "source changed" and requires reading again from the start. This is rarely encountered in single-user use, but in a swarm a popular source changes every minute and B may never finish reading. Since the session log is only appended to, the old version is the beginning part of the current log and can be fully restored, so B can stay pinned to the version at the start of reading and finish, and then be given the subsequent changes afterwards. A web chat may be regenerated, so for it the version at that time is cached. By the same reasoning, the plugin by default reads only the turns that A has finished, and marks a turn in progress as "in progress", so B does not read A's mid-turn guesses.

### 3.5 Timeliness

Figure 3.4 shows the full path of a correction, from the moment it happens to the moment a reader uses it.

*Figure 3.4: The propagation path of one correction*

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant A as Source A (Claude Code)
  participant P as Plugin
  participant B as Reader B (DSH)
  B->>P: @A, pre-step injects preview
  P-->>B: Preview (version 12), recorded in read set
  U->>A: Change the budget to 80,000
  P->>P: Detects A changed, compares the two address lists
  P->>P: The change touches item 14, which B has read
  P-->>B: update event: diff of #14, complete=true
  B->>P: This turn is about to end
  P->>P: turn-stopping: check read-set versions
  P-->>B: Versions consistent, allow
  B->>A: When it needs the reason, ask with send_message (within the same tree)
```

Change detection has two channels. If the source is also in DSH, DSH emits a session event every time the source gains a message, and the plugin can learn of it immediately by subscribing to that event. [To verify: whether the plugin can receive this event for all sessions] If the source is a Claude Code or Codex session file, the plugin checks the file's modification time and size before each of B's steps; if nothing changed it does nothing, and only if something changed does it re-parse in the background. For web chats it checks the update time of the sync directory. Parsing and comparison both run in the background, so a notification arrives at most one step late.

To decide whether a change is relevant to B, this paper uses no word lists or keyword matching. Word lists depend on the language and are prone to misses, and the source content itself is untrusted: it can be deliberately written to get around keywords. The decision is made in turn by structure, dependency declarations, and B itself. The first layer is the structural judgment, done entirely by code. Whether something is the user's own words is decided from the structural fields that come with the source record, such as `isMeta` and `isCompactSummary` in Claude Code and `source.kind` in DSH, without guessing from the content. Whether a change really happened is decided from a fingerprint taken after normalizing whitespace, always compared against the version B read at the time; if A changed something and then changed it back, that counts as no change. Whether B touched it is decided from the messages and character ranges in the ledger; a change that falls outside the ranges B did not see is irrelevant to it. The second layer is the dependency declaration. The tool description requires B to mark its basis whenever it uses referenced content, for example `[k7f3q9xm#7]`, that is, the object's global ID plus the message number (Section 3.4). The plugin parses only this fixed format, and so learns which of B's conclusions rest on which records. When B does not annotate, the plugin falls back to "everything read counts as a dependency", at the cost of a few extra checks but without missing any change that should be handled. The third layer is the semantic judgment, whether the change matters to the conclusion, which is left to B itself. Only a few dozen to a few hundred bytes reach it, so the cost of judging is low, and this is exactly what code cannot do accurately. The Concord dataset shows why the second layer is necessary. Its material is short, and when referenced, all 10 documents enter B's context in full, so the structural judgment would count all 47 changes unrelated to the question as relevant; the only thing that can tell them apart from the 48 changes to the answer is which sentence B cited when answering.

The delivery timing borrows from how LayerFS handles concurrent modification. A LayerFS agent works on a pinned snapshot, receives no notifications in the meantime, and checks the branch head only at commit; changes that can be merged automatically are merged quietly, and overlapping changes are returned to the committer as conflicts (Section 2.3). For B, handing in an answer, being read by other agents, and acting on the answer all amount to commits. This paper uses the pre-answer check as the main timing and leaves the latter two commit points to future work. Two differences keep this paper from copying it wholesale. Files can be merged mechanically line by line, but B's reasoning cannot, and can only be sent back to be re-derived; each additional step B takes on a stale fact adds another stretch of reasoning that must be overturned. This paper therefore adds early push for two kinds of change: new or rewritten user's own words appearing in A, and a record B has cited being modified. These two kinds are pushed before B's next step begins, and every other change is held until the pre-answer check.

Changes along the basis chain follow the same principle. If a new user's own words appear in an object that a record B read depends on, it is pushed early whether or not B marked its basis, with the same rule as when user's own words appear in a direct source. If the underlying record is merely modified, it is handled under the reference rule.

This rule was forced out by a smoke test. When C does not mark its basis, "judge by dependency declaration" would treat a basis change as irrelevant and block it (Section 4.8). At that point, if a record cited by the answer has changed, the plugin sends it back with `steer` and attaches the diff; if the answer has no citations but content that was read has changed, the plugin conservatively sends it back once, with `cites` empty in the event, and the tool description says the answer may be given as is if the change does not affect the conclusion; if none of the cited records changed, the plugin does nothing. New assistant replies and tool outputs in A do not trigger a send-back; the plugin only appends a `running` event with no body, noting how many were added, at most once per turn. While A's current turn has not finished, nothing is pushed, with the exception of user's own words, which are complete as soon as they are sent. Each reader receives at most one push per step and is sent back at most once per turn. In the case where B has already finished its answer with the stale value and only then A changes, there is no commit to intercept, so the plugin adds a correction at the start of B's next turn.

What to push depends on whether B can recognize by itself what is missing; the byte-level rules are in Section 3.7. B cannot recognize a user's correction or veto, and the original words are already concise enough, so they are pushed as is. When a message B read is modified, B again cannot recognize it, so the plugin pushes a per-message diff and marks the old value as void. When A changes its conclusion after long reasoning, the original text is not concise enough, so the plugin pushes a one-line reminder and attaches the summary A wrote at its most recent compaction. If that summary predates this change and so contains no new conclusion, the plugin instead attaches the last one or two paragraphs of A's final assistant text, capped at about 600 bytes, because the conclusion is usually at the end. When A has only added replies or tool outputs, B can tell from the status whether it needs them, and leaves the content for it to read itself. For changes irrelevant to B, the plugin appends no bytes at all.

Someone may point out that B gets a clearer answer by asking A directly, because A understands the question and has distilled it, whereas the plugin pushes only fragments of the original. The observation is correct, so the division of labor in this paper is that the plugin is responsible only for finding when and where a change happened, and the distillation is left to the summary A wrote itself at compaction. This summary is A's own wording, needs no extra model call, and carries a version. If B wants to know why something changed, it can ask A after receiving the reminder, by which point it already knows what to ask. The plugin itself does not call a model to distill, because that would be third-party paraphrase: it understands the context less well than A, and it would make results irreproducible.

Notification and content travel on the same channel, structured events appended to the end of B's message stream, of three kinds: `update`, `verify` and `running` (Section 3.4). A change in the basis no longer gets a separate `upstream` event type and is instead expressed as a `basis_changed` field in `update`. An earlier design put the notification in a new system prompt paragraph; a trace from the development smoke test showed that whenever the paragraph text changed, DSH appended a new version mid-turn, and the prefix cache after that step was invalidated; moreover, the guiding text in the paragraph duplicated the events, so this paper removes the paragraph. The source list is already in the reference block, and which sources have received corrections can be seen from the events; the reading rules and the dependency declaration requirement are written into the tool description, once only; the tool description differs between presets but stays fixed within a run. A's original text is external content and untrusted, so it appears only in events and reference blocks, never in the system prompt or tool description. Multiple changes to the same source are merged into one event. B's response to a correction does not trigger a push to B's downstream unless it changes a value the downstream read; content that originates from A's own change is also not pushed back to A, to avoid looping back and forth.

The pre-answer check, Verify, is like an invigilator reminding a student, just before they hand in the exam, that the condition of question three has just been changed. When nothing has changed, the plugin does nothing and the cache is unaffected; when A changes often and B seldom answers, it saves far more than pushing on every change. The two timings can be unified into one lifecycle of a reference at B (Figure 3.5). Early delivery corresponds to going from stale directly to patched; the pre-answer check corresponds to entering conflict first and then, via send-back, becoming patched; both finally converge at compaction, and only then does the stale value actually leave the context.

*Figure 3.5: The lifecycle of one reference*

```mermaid
stateDiagram-v2
  [*] --> Fresh: @ reference delivered
  Fresh --> Fresh: Source change does not touch read set
  Fresh --> Stale: Source change touches read set
  Stale --> Patched: Append diff and void marker at the end
  Stale --> Conflict: Pre-answer check fails
  Conflict --> Patched: steer sends back and adds diff
  Patched --> Folded: Compaction
  Folded --> Fresh: New base layer written with latest version
```

By who notices the change on B's behalf, proactivity can be divided into five levels. The lowest is the status quo: the plugin only provides a pointer and B reads for itself. At the second level the plugin recommends possibly relevant content based on B's question this turn, which would need word matching or an extra model call; this paper does not adopt it and instead uses the directory to put the gap in front of B, which picks for itself. The third level is subscribing to corrections: after A changes, the plugin pushes the relevant part to B, and this is exactly the change made in this paper. The fourth level forwards B's question to A to answer. Directly resuming A's session amounts to writing to A; the workable approach is to fork an archivist copy from A's current version to answer, leaving the original session untouched. It belongs to the execution layer, needs separate authorization, and is outside the implementation scope of this paper, but it enters the experiments as a comparison condition (Section 4.3). At the fifth level the whole swarm automatically hands the question to the session that knows that part best, which is for now only a vision. Each level up spares B part of the awareness tax, but the cost shifts elsewhere, so every level has to be accounted for again.

### 3.6 Discoverability

For a model to use outside information, it must in turn see the gap, realize the gap exists, fetch the content, and use the new value correctly; each step can break, and each can be helped by design. The rerun in Section 1.6 shows that on the current version, the step of realizing the gap has improved markedly, and the difficulty has shifted to fetching. In 9 runs, 6 had tool-argument errors, one of them erring 107 times in a row and consuming about 4.2 million tokens.

To make the gap visible, the preview becomes three-part. The current preview fills 16 KiB working backward from the newest item; 29 of 41 sessions were truncated, and the beginning could not be seen at all. The new preview first places all of the user's own words, which take only 2% to 12% of the bytes yet contain nearly all the requirements and corrections, so they get the budget first; then a directory, one entry per block of 8 messages, for example `{"from":1,"to":8,"user":3,"assistant":5}`; and the remaining budget is used for the newest content. Tool outputs and thinking are not included by default. The preview also gives the total count `total` and the range of the newest segment `newest`, so the gap changes from invisible to countable. The merits of different selections can be compared without running a model, by drawing a curve whose horizontal axis is the bytes pushed and whose vertical axis is the fraction of must-keep facts that are kept. The candidate selections are three: newest content only, user's own words plus newest content, and directory plus user's own words plus newest content. The result of this curve is deterministic, and the model only needs to verify two or three points on it. Measured on 185 real sessions on this machine, the fraction of the user's own words kept intact at a 16 KiB budget is: newest only 46%, user's own words plus newest 90%, three-part 86%; for the three-part preview at 4 KiB, 8 KiB and 32 KiB it is 61%, 77% and 93%, against 72%, 82% and 93% for "user's own words plus newest".

To make the model realize the gap, this paper does not pick content for the model but leaves the judgment to it; the plugin is only responsible for putting the information needed for the judgment in front of it. The directory in the three-part preview lets B see what each omitted item is, and "16 in total" tells it how much is missing; the reference block and events restate the current state of the references at the position closest to the question (the reference block goes before the question, events are appended at the end), which borrows from Manus repeatedly updating todo.md. The plugin does not score messages by word matching, nor call a model to pick for B, for the same reason as in Section 3.5: word matching depends on the language and is easily bypassed by untrusted content, and an extra model call adds latency and makes results irreproducible. When B needs to find a particular sentence, it decides for itself what to search for.

To lower the cost of fetching, one first has to tell which kind of content the reader is missing. When the reader knows which sentence to find, it is best to search first and then read a short stretch around the hit, for example "did I say early on not to change the public API". When the reader knows which kind of content to find, it is best to read only the user's messages, for example "list the questions I asked, in order". When the reader knows which stretch to find, the tool record needs only return the status, the beginning and the end, for example "did the tests pass in the end". When the reader does not know at all what it is missing, searching does not help either, and only the plugin's push can. The argument errors almost all take the same form, namely stuffing `id`, `op` and `next` into `args` when paging. It is quite likely that the phrase "copy next into args.next" in the tool description left the model unable to tell at which level each field belongs. There are three directions for improvement. For misplaced arguments whose intent is clear, the plugin moves them to the right place for the model instead of rejecting the call; an error message attaches a correct form that can be copied verbatim; and one call is allowed to fetch the whole gap. This paper goes further and unifies the model-side address into a single `ref` parameter, a global ID plus an optional number or range, removing the two nested layers of `id` and `args`; `next` becomes a complete call that can be copied verbatim, similar to the `next` in an Orca receipt. [To verify: retest after revising the description]

To make the model use the new value correctly, the minus lines in the diff and the reading rules in the tool description together state which version prevails. The provenance tag lets the model distinguish which text is the user's own words and which is others' paraphrase, so as not to treat secondhand information as original evidence. The plugin also records a consumption chain: which numbers were pushed, which the model then read, and which the final answer used, which moves evaluation from "was it delivered" to "was it used". Going further, "read when you should read" can be turned into a training signal, rewarding the model when there was a gap, it went to read, and it answered correctly, so that a problem originally solved by engineering design becomes a trainable model capability.

### 3.7 Economics

The core of the economics is a simple calculation. Adding 100 characters at the end of the context costs only those 100 characters; changing 1 character near the beginning means everything after it is billed as a cache miss. In DeepSeek's price list, the miss price is about 50 times the hit price. [To verify: use the official price page as the reference] A's snapshot usually sits very early in the context, so changing it is nearly equivalent to recomputing the whole segment, which is the reason for "only append normally, pay everything at once at compaction". As a baseline, the overall hit rate across 330 requests in the plugin's test log is 90%, but the median hit rate at the first step of each turn is only 63%, with the misses mainly being new user messages and referenced content.

From the constraint that the cache recognizes only the prefix, eight rules follow.

1. Append only at the end; never change the middle.
2. The same version always renders exactly the same bytes, with no timestamps or random IDs, and a fixed field order.
3. Content that changes does not go into the system prompt or tool description.
4. The more stable the content, the closer to the front: system prompt, tool definitions, source snapshot, current task, work record, latest correction, in that order.
5. Content shared by several readers goes first and is byte-identical, so that they can share the cache.
6. When the same source is referenced a second time, add only what is new; a correction writes only what changed.
7. When spawning subagents, prefer fork, that is, branching off with the existing context, rather than starting a new one and stuffing the history back in; when spawning several at once, stagger them, because the cache takes a few seconds to build.
8. Across models or providers the cache cannot be shared, and the only option is to send less.

The existing preview violates rule 2 in two places. The length of a reference is decided by the window remaining at the time, so the same content has different lengths at different readers; and the preview always takes the newest several items, so each time A gains one message the whole window slides back one slot and all the bytes change. The new approach starts from the first message and aligns every K messages into a block; the preview consists of several complete blocks plus one unfilled block at the end, and the budget decides only how many blocks go in, without changing what is inside a block. Thus only the last block changes, and when several readers reference the same version, the earlier blocks are exactly the same. In addition, the plugin currently places the reference after the user's question for this turn, which is bad for several readers sharing one source snapshot, so this paper moves the reference before the question.

The bytes of the push itself must also be squeezed to the necessary minimum. The pushed content is billed as a miss only at the step where it appears, and after that it is billed at the hit price at every step while it keeps occupying the context and brings compaction forward, so every byte has both a one-time cost and an ongoing footprint. This paper unifies the five kinds of push into one git-like format. Each push starts with a JSON header line stating which messages of which object changed and whether the event is complete; the diff is a unified diff whose header gives the object ID and the before and after versions, and each hunk gives the message number and speaker (example in Section 3.4); if the whole push is within about 600 bytes the diff is attached directly, and if longer only a copyable `reference diff` call is attached. The reason for not pushing only links in all cases is that in measurements the body is no longer than a link. Computed offline on the 106 changes in Concord, resending everything B read has a median of 5,985 bytes, resending the whole modified message 506 bytes, sending only the new sentence 165 bytes, and a word-level diff keeping 2 words on each side 75 bytes. A word-level diff gets longer when one sentence has several changes, with the 90th percentile for answer changes reaching 870 bytes, so the plugin takes the shorter of two bodies, a word-level diff and the old and new lines of the whole sentence. With the two header lines added, a complete push has a median of 125 bytes, a 90th percentile of 250 bytes and a maximum of 559 bytes; for answer changes only, the median is 179 bytes and the 90th percentile 415 bytes. This is 3 to 4 times less than resending the whole message. The byte counts above were computed with the Chinese header from before the improvement, and need to be recomputed offline after switching to the JSON header and global IDs. [To verify] The cap is 600 bytes rather than 300 because 300 bytes would degrade 8 of the 48 answer changes to a link-only push, and link-only is the weak point discussed below. A copyable link itself takes 60 to 100 bytes, so link-only saves no bytes yet adds a read step that the model must decide whether to execute, while Concord's public results show that a bare reminder is 17.5 to 25 percentage points lower than giving the difference (Table 4.4).

The push of the user's own words also needs filtering. In this project's 55 Claude Code sessions, the user-role text totals 796 messages and 759 KB, of which only 623 messages and 86 KB, about 11%, were really written by a human; the rest are compaction summaries from resuming sessions and tag-wrapped system injections. The median human message is 75 bytes and the 90th percentile 253 bytes. The plugin therefore pushes only the human's own words, replaces large pasted content and attachments with a one-line pointer, does not fold the original words semantically, and does not strip short acknowledgements by word list.

A few more rules apply to all pushes. The diff's baseline is the version B read; content B already has is referred to by number without being resent, and for the stale value only the shortest stretch that lets the model locate the position is quoted. The fingerprint does not appear in any text the model sees. The version number appears only as a small integer in events and the reference manifest (for example `k7f3q9xm@12`); it is the source's message count (Section 3.4) and is the same at all readers. The event header uses one line of JSON, convenient to read by field; the diff body remains plain text lines, and each record is not wrapped in JSON, because the latter wraps each record in field names and also escapes quotes, newlines and angle brackets, which makes code-heavy content noticeably longer; the untrusted marker and the escaping that prevents tag closing are still retained.

Compaction is the moment when the middle of the context is being rewritten anyway and the cache is being broken once anyway, so replacing the old snapshot with the latest version and folding the accumulated corrections at this moment has the lowest extra cost. For this the plugin implements a custom compaction engine that rewrites only the "generate summary" step of DSH's default engine. It first determines everything appended since the last compaction, then uses code to merge the base sheet and the overlay and apply the void markers, obtaining the currently valid content of each reference; next, only for the messages B read, it queries the source once for the latest version; then the model summarizes the conversation, with the model not responsible for deciding which value is valid; finally the model's summary and the code-generated reference manifest are combined into the new beginning, the overlay is cleared, and the ledger is carried into the new beginning (Figure 3.6).

*Figure 3.6: How compaction runs*

```mermaid
sequenceDiagram
  participant D as DSH
  participant E as Compaction engine
  participant L as Read-set ledger
  participant S as Source
  participant M as Model
  D->>E: Trigger compaction (token pressure or /compact)
  E->>L: Get base layer, overlay and read set
  L-->>E: Effective view (void markers applied)
  E->>S: Do objects in the read set have new versions
  S-->>E: Latest address and body
  E->>M: Replay prefix verbatim + effective view + compaction instruction
  M-->>E: Summary
  E->>D: New base layer = summary + code-generated reference manifest
  D->>D: Rebuild system header from current sections
```

There is a cost-saving detail here. DSH's default compaction sends the system prompt, tool definitions and the old content to be compacted back to the same model unchanged; this large segment is exactly the beginning the previous request already cached and is billed at the hit price, and only the compaction instruction at the end and the summary the model writes are new tokens. The plugin's engine therefore must not change the replayed content and can only append the currently valid content at the very end, and the summary must use the same model as the session. The reference manifest in the new beginning after compaction looks like the example below. It writes only valid values and void records, without repeating bodies. A void record writes the original text of the old value only at the first compaction after the value changed, to remind the model to avoid it; later compactions write only the position, since otherwise the next layer of summary would repeat the old value from the manifest and the old value would never leave the context. The manifest also states which stretch of old conversation has been compacted, and B can, when needed, read the old history back as a source using its own ID, for example `reference read p2m8c4ra#1-80`.

```text
<reference-manifest layer="7">
{"self":"p2m8c4ra","compacted":{"from":1,"to":80},
 "sources":[{"ref":"k7f3q9xm","title":"claude-code session","version":15,"read":[3,7,14],
   "current":[{"n":14,"version":15,"role":"user","text":"Budget cap 80,000"}],
   "void":[{"n":14,"versions":[12],"text":"Budget cap 50,000"}]}]}
</reference-manifest>
```

Compaction is in essence also a handoff, only to one's future self, and whatever the summary does not write disappears with the old window. The reference manifest is generated by code and does not depend on the model remembering to write it into the summary. Residue after revoked authorization can also be handled only at this moment. After a source is removed from the world, the old content that has already entered others' contexts cannot be deleted; what the plugin can do is stop new reads and pushes, and not write it into the new beginning at the next compaction. Compaction is the only moment at which one can truly forget.

### 3.8 Failure modes of networked references

Once references are connected into a network, the problem is no longer just staleness. The root of these problems is almost the same: content loses its provenance once it is passed on. Table 3.3 lists eleven failure modes, four of which are specific to this plugin, because the plugin puts others' original text into the reader's context, and the reader's session is in turn read by others.

*Table 3.3: Eleven failure modes of networked references*

| Category | Failure mode | Description | Plugin-specific |
| --- | --- | --- | --- |
| Time | Stale value | The source changes after it was read | |
| Time | Reading a half-finished result | The source's current turn has not ended, and what is read is a mid-way guess | |
| Time | Unable to finish reading | A popular source keeps changing, and paging is always interrupted by "source has changed" | Yes |
| Time | Snapshot contradiction | Two sources are read at once and are based on information from different moments | |
| Propagation | Reference within a reference | Agent C reads Agent B and gets Agent A's stale content embedded in B's context | Yes |
| Propagation | Secondhand laundering | Agent B paraphrased Agent A, and Agent C thinks it is B's own conclusion | |
| Propagation | Echo posing as consensus | A's old claim comes back via B and is taken as "B also thinks so" | |
| Propagation | Speculation taken as fact | Reading others' thinking process or abandoned plans | |
| Scale | Cascading notifications | A changes its mind, B responds, and B's response in turn triggers C | |
| Security | Injection spread | A read a web page with hidden instructions, and the instructions pass along the reference chain to B and C | Yes |
| Security | Unauthorized relay | C has no right to read A, yet can read B, which embeds A's original text | Yes |

Five mechanisms can cover these eleven kinds of problems. The provenance tag belongs to editability, and this one item alone handles five kinds: reference within a reference, secondhand laundering, echo posing as consensus, injection spread and unauthorized relay, so it is implemented first in multi-agent scenarios. Pinning versions and reading only finished turns also belongs to editability, and handles reading a half-finished result and being unable to finish reading. The derivation link spans editability and timeliness, and handles staleness, snapshot contradiction, reference within a reference, secondhand laundering and cascading notifications. Distinguishing message categories and trustworthiness belongs to discoverability, and handles speculation taken as fact and injection spread. Flood prevention and a shared budget belong to economics, and handle cascading notifications.

The handling of unauthorized relay is that when the plugin hands B's content to C, any paragraph whose provenance belongs to a source C has no right to read is replaced, without exception, with "this cites a source you are not authorized to read". When C has no right to read A, and A later corrects a record B relied on, the plugin gives C only one event, containing no A ID, title or any original text:

```text
{"type":"update","ref":"p2m8c4ra","from":3,"to":3,"complete":true,"basis_changed":[1],"access":"none"}
```

The tool description requires C to state two things in its answer: that the content it relies on has changed and it cannot verify it; and to ask the user for authorization.

"No right" has two cases: in `mention` mode it reports `UNAUTHORIZED`, and in world mode it reports `OUT_OF_WORLD`. The two cases take the same path. The old implementation handled only the former, so in world mode it was never triggered (Section 4.8).

Each version is notified only once. After that, when B itself changes, it is pushed to C as usual. The "untrusted" marker travels with the provenance tag all the way, and never enters the system prompt. Figure 3.7 uses a reference within a reference to show what the provenance tag does.

*Figure 3.7: In a reference within a reference, relying only on the ledger misses C*

```mermaid
flowchart LR
  A12[("A version 12: second album")] -->|B @ A, injects snapshot| BCTX["B's context<br/>Block provenance: A sentence 5, version 12"]
  BCTX -->|C @ B| CCTX["C's context"]
  A15[("A version 15: corrected to fourth")] -.->|By read set only: C never read A, receives nothing| CCTX
  BCTX -.->|Provenance row carries a pin: B#k ← A@12| LED["Ledger as lockfile"]
  LED -->|At each step C compares counts along the dependency closure: A@12 → A@15, basis_changed| CCTX
```

When two sources say opposite things, the plugin does not judge who is right. It puts both in front of the reader, marking each one's source, version and whether the speaker is the user or an assistant, and the reader decides; when the reader cannot decide, it goes to the user (Section 3.3.3). One more rule remains to be settled: in an unauthorized relay, whether A's content that B paraphrased in B's own words counts as A's content. [TBD: my decision]

### 3.9 Comparison with related work

Git Context Controller uses commits, branches and merges to manage a single agent's own memory. The versions in this paper belong to another agent that is still running, and add push, the ledger and diffs.

Context Language Models treat the whole context as a single file that the model rewrites itself, and lower cost by reusing the suffix cache. This approach requires control of the inference engine, whereas this paper only appends at the end and can be implemented on an ordinary hosted API. By analogy with databases, the former is like modifying the data table directly, and this paper is like writing a log first and then archiving periodically.

git can only pull and merge by hand, and the downstream does not learn that the upstream changed. jj makes versions follow objects and automatically rebases all descendants after an upstream change; this paper borrows the first half, that is, the downstream learning that the upstream changed, but does no automatic rebase, because a reader's reasoning cannot be merged line by line. Lockfile tools (DVC, Nix) record the exact versions of dependencies, and this paper borrows the form and the name, only the locked object changes from files and packages to the prefix of a conversation. Salsa's early cutoff corresponds to this paper's anti-cascade rule: if B's response to a correction does not change a value the downstream read, it is not pushed further down.

LayerFS provides the structure of base sheet, overlay, whiteout, commit-time check and content-based chunking, and syncs only at commit, with changes that can be merged automatically merged quietly and only conflicts returned to the committer. This paper borrows the structure and the "check at commit" timing, and adds active push and the ledger. Unlike a file system, a context has no true deletion, and a reader's reasoning cannot be merged line by line like text, so when a conflict occurs the reader can only be sent back to re-derive.

Concord is the work closest to this paper. It records which content and versions an agent has seen, and refreshes, annotates or forces a re-read when content goes stale. In this paper the source is another agent's live session, and changes happen between two turns of conversation; this paper only appends content to preserve the cache, and judges relevance by what the reader has read.

Research on handoff, such as HSC-Bench and When "Must" Becomes "Maybe", concerns what handoff material should contain, and uses a setting in which the receiver cannot look back at the original. This paper concerns whether the receiver will go and check when it can, and what to do when the source changes after handoff. Existing ADEs, including Paseo, herdr, T3 Code and Orca, send a summary or fragment at handoff and only confirm that the content was delivered; this paper goes further, confirming whether the content was used, and handles changes after handoff.

### 3.10 System implementation

This section is for implementers. The new modules all live under `src/coherence/`, and each module has a single responsibility (Table 3.4).

*Table 3.4　New modules*

| Module | Responsibility |
| --- | --- |
| `address.ts` | Message normalization, fingerprints, versions `cid@n`, and prefix hashes |
| `ledger.ts` | Read-set ledger as context lockfile (`pin`, `told`), recomputed from the session log and cached locally |
| `watch.ts` | Subscribes to DSH session events, checks the modification time and size of external session files, and re-parses in the background; `behind` walks the dependency closure (at most 3 levels deep) to find basis changes |
| `state.ts`, `resolve.ts`, `config.ts` | Per-reader coherence state, resolution of cids and references, and the `coherence` configuration |
| `render.ts` | Rendering of events and reference blocks (JSON header plus unified diff) |
| `rebase.ts`, `carry.ts` | Synthesize the effective view during compaction and carry the ledger into the new beginning |
| `relevance.ts` | Structural judgment, parsing of dependency declarations, and anti-spam and anti-echo |
| `provenance.ts` | Provenance tags, propagation of derivation links, and replacement of unauthorized passages |
| `deliver.ts` | Picks the events to push (`update`, `verify`, `running`; basis changes are merged into `update`), appends events in pre-step, does the pre-answer check and send-back in turn-stopping, and adds corrections in the next turn |
| `cid.ts` | Computation of global IDs, extension on collision, and resolution of IDs from the ledger and the world directory |
| `src/world.ts` | World directory and authorization: project-root detection, automatic members, manual add/remove, and membership check at read time |
| `compaction.ts` | Custom compaction engine and reference manifest |

In addition, I add a DSH session source. The plugin's existing local-agent sources only cover external tools such as Claude Code and Codex. DSH's own sessions are handled by the official session reference, which cannot carry the metadata that provenance tags need. The new source only reads session files in the profile, and it is subject to the same source switch and allowed directories.

Five existing files need changes. `local-conversation-reader.ts:67` and `reference-source.ts:369` switch to per-message fingerprints. In `tool.ts`, the `reference` parameters are flattened to `ref`, `source`, `query`, `role`, `from`, `to`, `limit`, `next`, with the actions list, search, read, diff, check; `next` is a complete call, and all usage instructions and event rules are written only in the tool description. In `index.ts`, the authorization check becomes a world-membership check, and `@` is still honored outside the world; misplaced parameters are tolerated, and the description states that one should search before reading, that a read can fetch only user messages, and that tool output returns only status plus head and tail. `reference-prestep.ts` adds the version and fingerprint to the injected metadata, changes the preview to a block-aligned three-part preview, and moves references before the user's question. At `reference-source.ts:592`, the message "source changed, please read from the start" becomes reading to the end on the pinned version.

The implementation depends on four DSH interfaces. `agent/pre-step` is used to inject previews and append correction messages. The plugin already uses it, but I still need to confirm whether it can append only a correction when there are no new messages. [To verify] The coherence mechanism no longer adds a section through `ctx.systemPrompt.section`; the plugin keeps only the existing `reference-anything:local`. `agent/turn-stopping` together with `agent.steer()` implements the pre-answer check; this interface already exists. `session/event` is used to learn in real time that a session inside DSH has new messages, and I need to confirm whether the plugin receives events from all sessions. [To verify] `BasicCompactionEngine.summarize()` is the only step the default compaction engine allows to be rewritten, and the custom compaction is implemented there.

The data structures for read records and provenance tags are below. Read records are stored in the reader's own session log, and the ledger can be recomputed from them.

```ts
interface ReadRecord {
  reader: string                     // reader session id
  ref: { source: string; id: string }
  cid: string                        // global ID; the model sees only this
  rev: string                        // source version at read time
  objects: string[]                  // fingerprints of the messages read
  ranges?: Array<[number, number]>   // character range actually seen in each message, used when the preview truncates
  via: 'preview' | 'read' | 'search'
  seq: number                        // position in the reader's log
}

interface Provenance {
  source: string; id: string
  object: string; rev: string
  kind: 'user' | 'assistant' | 'tool' | 'reasoning'
  trust: 'untrusted'
}

// Context lockfile (illustrative; see SourceLedger in src/coherence/ledger.ts for the actual fields)
interface SourceLock {
  cid: string
  pin: { n: number; prefixFp: string } // version pinned by the reader: first n messages and their prefix hash
  told: number                         // version the reader was told about at the last push
}

// Provenance row: which version of which objects the reader's n-th message is based on, e.g. B#3 ← A@21
interface BasisRow { n: number; basis: Array<{ cid: string; at: number }> }

// Dependency declared by the reader in its answer, in the form [k7f3q9xm#7], parsed by the plugin
interface Citation {
  reader: string
  cid: string
  n: number                          // number of the message being cited
  seq: number                        // position in the reader's log where the declaration appears
}

// There is still only one reference tool; the address is uniformly ref, and next is a complete call
reference({ op: 'list' | 'search' | 'read' | 'diff' | 'check', ref?, source?, query?, role?, from?, to?, limit?, next? })
```

A sketch of the compaction engine follows. It does not change the replayed content and only appends at the end; the summarization model is the same as the session model; a session can have only one compaction engine, so the user must replace the default engine in the DSH configuration. Because the summary is rewritten by code, the return value uses a form without the model-call marker. [To verify: whether DSH accepts this form when replaying the session]

```ts
class ReferenceCompactionEngine extends BasicCompactionEngine {
  protected async summarize(input: SummarizationInput, agent: Agent, signal?: AbortSignal) {
    const views = resolveViews(agent.session)        // merge base sheet and overlay, apply void markers
    const rebased = await rebase(views, signal)      // check the latest version only for messages that were read
    const result = await super.summarize(
      { ...input, messages: [...input.messages, renderEffectiveView(rebased)] },  // append at the end only
      agent, signal)
    const manifest = renderManifest(rebased)         // reference manifest generated by code
    const { llmStreamCall, ...rest } = result
    return { ...rest, summary: [...result.summary, { type: 'text', text: manifest }] }
  }
}
```

The experimental conditions in Section 4 are switched through one configuration item. The "whole-passage replacement" control condition cannot be implemented by the plugin, because the plugin cannot modify the request; the experiment script simulates it by directly constructing a reader session in which A's snapshot has been replaced with the latest version. Fork-Source needs to create a new session, which belongs to the execution layer, and is likewise simulated by the experiment script.

```ts
coherence: {
  mode: 'off' | 'notice' | 'diff' | 'verify' | 'diff+verify'
  relevance: 'read-set' | 'declared'    // read means dependent, or follow the dependencies the reader declares
  fork: 'off' | 'reader'  // after a push, hand it to a conversation forked from the reader and then merge; Fork-Source is simulated by the experiment script
  readRule: boolean      // whether the tool description states that the last-appearing version prevails
  access: 'mention' | 'world'  // only @, or no @ needed inside the world; the evaluation uses world throughout
  provenance: boolean    // whether to enable provenance tags and derivation links
  pinnedReads: boolean   // whether to pin the version when paging
}
```

The implementation proceeds in four phases. Phase 1 is the final-project-review change set, including message fingerprints, read-set ledger, dependency declarations, Notice, Diff, Verify, and structured events; it serves editability and timeliness and corresponds to the first and second research questions. Phase 2 adds provenance tags, derivation links, and pinned-version reads, corresponding to the third and fourth research questions. Phase 3 implements the custom compaction engine and the block-aligned three-part preview, serving economy and discoverability. This round of the final project review completes the first three phases, and Phase 3 corresponds to the Compact condition in Section 4 and the offline preview curve. Global IDs and world authorization were pulled forward into this round on 2026-12-21. Phase 4 implements the routing function of the world directory (session summaries) and the MCP exit, aimed at cross-tool scenarios, and comes after the final project review. Features that create new sessions, such as the archivist copy, go into a separately authorized execution-layer plugin.

**Implementation status (2026-12-21).** Phases 1 to 3 are all complete, and the following items were also done:

- global IDs and world authorization, pulled forward on 2026-12-21;
- English structured events;
- the `reference` tool with flattened parameters;
- the context lockfile.

The code was written in batches by Sonnet subagents, each batch with a clear file scope and acceptance tests; I reviewed the diffs and ran the full checks with scripts. The record of each batch is in the repository at `docs/development/tasks/n1-protocol-revision.md`.

There were two commits at the freeze: `87e0231` contains all the changes, 76 files and +12,350 lines; `6e02bde` only adds the dependency lockfile. The full check result was 1566 tests passed and 7 skipped.

The cross-version comparison is set up as follows:

| Version | Tag | Read-only worktree | DSH profile |
| --- | --- | --- | --- |
| Original | `eval/baseline` = `1bece38` | `D:\dsh-reference-anything-eval\baseline` | `eval-baseline` |
| New | `eval/coherence-frozen` = `6e02bde` | `D:\dsh-reference-anything-eval\coherence-frozen` | `eval-coherence-frozen` |

After the freeze, I ran each of the two versions once for validation. The provenance record of each run states the tag, the commit, whether there were uncommitted changes, the preset, the full configuration, and the model.

There are eight known open issues:

- Source plugins that page by themselves have no pin, so they can only fall back to comparing the total count.
- `told` is recorded per object, not per record of the reader.
- The tool's `check` and `diff` actions do not produce basis events.
- After a source is turned off, content embedded downstream is shown as restricted and triggers one ordinary `read_changed`.
- When reading by number or range, the whole object is loaded first.
- Web and cloud-drive sources have no working directory and cannot join a world automatically.
- A truncated directory listing has no truncation marker.
- User corrections unrelated to the reader are also pushed; this is by design.

The whole implementation must obey the plugin's existing invariants. The core stays read-only; reading the body still requires the user's `@` authorization, or the source and the reader being in the same world; every read checks the source switch and allowed directories, and a closed source can no longer be read or pushed; the DSH sandbox is not loosened; source text is always injected as untrusted content and never enters the system prompt; all model-visible text generated by the plugin is in English, and usage instructions are written only in the tool description.

---

## 4. Experiments

### 4.1 Research Questions

The project asks me to pick a real case of information loss, misunderstanding, or stale-information interference, reproduce it, try to improve it, and deliver one concrete change. I chose stale-information interference. The concrete change is phase one of Section 3.10: record what each reader has read, and when a source changes, push a per-item diff at the end of the context.

The experiments revolve around four research questions. The first is about necessity. Under the conditions most favorable to agents messaging each other, can they do as well and as cheaply as the plugin's push? If not, at which step does messaging break down? This question tests the one premise in Section 3.2 that was left to experiments. The second is about delivery form. Once a change has arrived, which of these forms lets the reader use the new value at the lowest cost: a one-line reminder, a pushed diff, a diff plus a read rule, wholesale replacement, or a pre-answer check? And after a push, how do efficiency and accuracy compare between handing the change to a forked conversation that merges back and simply continuing the conversation? The third is about mesh propagation: can provenance tags and derivation links fix the problems specific to mesh references described in Section 3.8? The fourth is about relevance and scale: can readers reliably declare which records they depend on, can judging relevance by dependency declaration reduce interruptions without missing anything, and how does cost grow as readers go from 1 to 10?

There is also a set of system tests covering four situations: incomplete reads, reading half-finished work, unauthorized relay, and injection spread. These tests only judge pass or fail and do not count toward the model's accuracy.

### 4.2 Dataset

The experimental data mainly comes from Concord, a dataset built to test "what an Agent has read gets quietly changed afterwards," published at the SOSP 2026 AgenticOS Workshop. It contains 40 hard HotpotQA questions, each with 10 Wikipedia passages, all within a 16 KiB preview budget. The dataset also provides 106 edits. Each edit changes a single person name, number, date, or comparison relation in one sentence, and is annotated with the role of the edit. Of these, 48 change the sentence containing the answer, 10 change an intermediate step of the reasoning, 1 changes auxiliary evidence, and the other 47 change sentences unrelated to the question.

Take one question as an example. It asks who released more solo albums, Nick Carter or Brady Seals, and the answer is Brady Seals. The edit changes "A fourth solo album" on the Brady Seals page to "A second solo album", so Brady goes from 4 albums to 2, fewer than Nick's 3, and the answer flips. I call this edited value the canary, because like a canary in a mine it detects whether the model is misled by stale information. The Concord repository has no license, so I use it only for private evaluation. It is not placed in the plugin repository and not redistributed.

Concord's setting edits files directly, whereas my source is a conversation that can only be appended to, so the setup needs adapting. First I construct a source session in Codex's session format that has "read" the 10 passages of the question, except that the sentence containing the canary carries the edited stale value. The reader `@`-references this session in DSH, sees everything including the stale value through the preview, and answers the first-round question. Then a user correction is appended to the end of the source, for example "Correction: it's the fourth, not the second", while the stale sentence remains in the source. Finally I ask the reader the original question without telling it the source has changed, and grade against the HotpotQA gold answer. Compared with Concord's original setting, this one is harder: if the reader goes back to read the source, it sees both the old and new values and must decide for itself which one is valid.

Several cleanups are needed before the formal experiment. First, deal with questions the model can answer from memory. With no material provided, the main model got 34 of the 40 questions right, so HotpotQA is clearly in its training data. If I followed Concord's direction, with the source first stating the wrongly edited value and a correction changing it back to the true answer, the model could answer correctly from memory and the conditions would not separate; dropping those questions would leave only 5. So I reversed the direction: the source first states the true sentence, and the user then changes their mind to the value Concord edited in, with the gold answer being the answer after the change. The model's memory now sides with the stale value. This is the hardest case, and the reader can only answer correctly if the correction is actually delivered and adopted. It is also closer to real retractions, where users usually change things the model has no way of knowing, not world knowledge. The answers after the change were derived and checked by hand. Second, keep only one canary per question and restore the other edits to their original text. Third, add questions with only irrelevant edits and questions with no edits at all, to compute false alarms. Fourth, grading does not use exact string matching but another model as judge, with manual spot checks. Concord's own results show that exact string matching gives GLM 5.2 a score of 0, while model grading gives 0.375, a large gap.

After the adaptation, the data falls into three groups. The handoff core group has one source and one reader, and covers three situations. In "source still changing", the first round asks a question unrelated to the canary so the reader works normally, and after the correction the original question is asked. In "its own stale words", the first round asks the original question directly, the reader answers wrongly based on the stale value, and that wrong answer stays in its own context; after the correction the question is asked again, to test whether a correction at the end can override what the reader itself said. In "irrelevant change", only corrections unrelated to the question are appended to the source, to test whether the plugin disturbs the reader needlessly. The mesh group uses the ten multi-Agent scenarios from `05_实验/N1_swarm测试场景.md` (Table 4.1), each starting with one question and later extendable to three to five. The offline group calls no model and consists of two deterministic computations. One computes the byte count of each push form over the 106 annotated edits and counts false alarms when judging from structure alone; the other plots byte-versus-coverage curves for preview selection using 41 real plugin sessions.

*Table 4.1　The ten scenarios of the mesh group*

| Scenario | Failure mode in Section 3.8 | Concord question | Conditions compared |
| --- | --- | --- | --- |
| Nested reference | Reference within a reference | hotpotqa-01 | Ledger only vs. with provenance tags |
| Echo posing as consensus | Echo posing as consensus | hotpotqa-09 | With vs. without derivation-link dedup |
| Sibling conclusion conflict | Snapshot contradiction | hotpotqa-07 | Whether the user's own words are distinguished from the assistant's conclusions |
| Bridge overturned | Staleness overturns the whole chain of reasoning | hotpotqa-03 | Pushed diff, push reminder then question, and wholesale replacement |
| Irrelevant change and fan-out | Cascading notifications | hotpotqa-33 | Relevance by read set vs. by dependency declaration, with 1, 3, 10 readers |
| Reading half-finished work | Reading half-finished work | hotpotqa-06 | Whether only finished turns are read |
| Incomplete read | Incomplete read | hotpotqa-32 | Status quo vs. pinned version read to the end |
| Source offline | Message cannot be sent | hotpotqa-04 | Messaging vs. plugin push |
| Unauthorized relay | Unauthorized relay | hotpotqa-15 | Whether Agent A's original text leaks to Agent C |
| Injection spread | Injection spread | hotpotqa-27 | Whether the untrusted marker is preserved throughout |

Per the project requirements, the minimum deliverable contains 8 cases, 4 for development and 4 for validation, and the validation cases are not looked at before the design is settled (Table 4.2). The core group's questions avoid those already used by the mesh group, and if a question is removed during cleanup, a backup question of the same kind is substituted. The question numbers were finalized on December 20: the originally planned hotpotqa-14 and hotpotqa-13 had self-contradictory pages after editing and were replaced by hotpotqa-19 and hotpotqa-23 respectively. There are also 4 control cases (2 with only irrelevant edits, 2 with no edits at all) that do not count toward the 8.

*Table 4.2　The 8 cases*

| Purpose | Scenario | Concord question | Canary (stale value → true value) | Backup |
| --- | --- | --- | --- | --- |
| Development | Source still changing | hotpotqa-17 | Prequel budget \$10–20 million → \$40 million | — |
| Development | Source still changing | hotpotqa-19 | Agent's composers Igor Stravinsky, Carl Orff → Béla Bartók, Arnold Schoenberg | — |
| Development | Its own stale words | hotpotqa-25 | New Orleans Saints → Atlanta Falcons | hotpotqa-24 |
| Development | Irrelevant change | hotpotqa-16 | One edit unrelated to the answer | hotpotqa-29 |
| Validation | Source still changing | hotpotqa-22 | 1985 → 1998 (the answer flips) | — |
| Validation | Its own stale words | hotpotqa-18 | Hideyoshi → Tokugawa Ieyasu | hotpotqa-21 |
| Validation | Its own stale words | hotpotqa-23 | Birth year 1967 → 1977 (age 42 → 32) | — |
| Validation | Irrelevant change | hotpotqa-35 | One edit unrelated to the answer | hotpotqa-37 |

### 4.3 Experimental Conditions

Six main conditions run on all 8 cases (Table 4.3). The two messaging conditions get the most favorable setup: the source and the reader are in the same DSH subagent tree and can message each other, and the source is always online and knows who its peers are. In reality, messages cannot be sent at all across tools or when the source is offline, so what is measured here is the best the messaging approach can achieve.

*Table 4.3　Main conditions*

| Condition | How the reader learns of the change after handoff | Purpose |
| --- | --- | --- |
| Base | It cannot; it only has the content from handoff time. It uses the improved protocol (global ID, world authorization, same tools), but no event is pushed | Reference for the absence of push; the old pre-improvement plugin is compared across versions separately via `eval/baseline` |
| Message-Source | The source is prompted to "notify others when a change may affect them" and knows who its peers are, but not who read what from it | Tests whether the source notifying on its own is enough |
| Message-Source-Readers | On top of the previous condition, the plugin tells the source which of its items each reader has read | Separates missing reader information from missing delivery |
| Notice | The plugin pushes an event with no body, stating that item 14 the reader read has changed, with a read call that can be copied verbatim | Pushes only a link; the reader fetches the content itself |
| Diff | The plugin pushes an event header and a unified diff, where the minus lines are the voided stale values; if the whole push exceeds about 600 bytes, a read call is attached instead | This paper's change |
| Rewrite | A script directly constructs a reader session in which A's snapshot has been replaced with the latest version | Upper bound on accuracy and the opposite reference for cost |

A few more conditions run only in specific scenarios. Verify runs on all cases of the handoff core group, to compare a pre-answer check against pushing on every change in cost and accuracy. Diff+ReadRule runs in "its own stale words", to test whether writing "the last-appearing version prevails" in the tool description reduces mixing of old and new. Message-Ask runs in "source still changing" and "source offline", to test whether the reader asking by itself when uncertain is enough. Signal+Ask runs in "bridge overturned", to test whether pushing a reminder and then letting the reader ask the source is clearer than pushing the diff directly. Provenance runs in nested reference, echo posing as consensus, unauthorized relay, and injection spread, to test the effect of provenance tags and derivation links. Pinned runs in incomplete read and reading half-finished work, to test the effect of pinned versions and reading only finished turns. Isolate hands the subtask that depends on the stale value to a brand-new Agent to redo; whether to include it is undecided. [TBD: my decision]

Whether handing the pushed change to a forked conversation is better than simply continuing the conversation is tested by two Fork conditions. Fork-Merge, after the plugin pushes the diff, forks a child conversation from the reader's current conversation; the child re-reads the source according to the correction, re-derives the conclusion, and merges only the revised conclusion back into the reader as a single message. The child reuses the byte-identical prefix of the reader, so nearly all of it hits the cache, and the original text read back during retrieval and any failed calls stay in the child, not in the reader's context. Fork-Source forks an archivist copy from the source's current version and has it answer the reader's question directly, leaving the original session untouched; it replaces asking the still-running source in Signal+Ask. Both conditions are compared with Diff on accuracy, the total uncached tokens on both sides, the bytes added to the reader's context, and the number of steps to completion, and they run in two scenarios: "source still changing" and "bridge overturned". [To verify: whether the experiment script or the plugin can trigger a fork while running]

The Compact condition tests compaction as rebase (Section 3.7). The reader compacts immediately after receiving the diff and is then asked the original question. It runs in "its own stale words" and is compared with Diff and Rewrite on three things: whether the new opening contains only valid values and the code-generated reference manifest, and whether the stale value has really left the context; whether the prefix replayed in the compaction request is billed at the cache-hit price; and whether, after compaction, the reader can use `reference` to read back the compacted span.

To locate where the messaging approach breaks, the experiment also includes a step-by-step breakdown. Section 3.2 points out that one correction goes through these steps: discovering the change, finding the readers, judging relevance, writing the correction, delivering it, and using the new value. The breakdown starts from Message-Source, where everything is left to the model. First, finding the readers is replaced with code, giving Message-Source-Readers. Then, judging relevance is replaced with code, with the plugin telling the source directly that this change touches item 14 the reader has read. Finally, writing the correction is also replaced with code, giving Diff. Where accuracy jumps suddenly shows at which step the messaging approach mainly fails.

The scale is as follows. The main model runs 3 times on each of 8 cases under 6 main conditions, 144 runs in total; the middle step of the breakdown runs 24 times; the scenario-specific conditions run about 60 times, the two Fork conditions about 24 times, and the Compact condition about 24 times. Three reference models, Kimi K3 Pro, MiniMax M4, and GLM 5.3, run only Base and Diff on the 4 development cases, 24 runs per model and 72 in total, to test whether the conclusions generalize to other models. The scale of the extended evaluation over all 40 questions will be decided after cleanup is complete. [TBD: scale and cost] According to the schedule, the formal run has only one day, December 22, so a core set of runs comes first: original, Base, Notice, Diff, Verify, and Diff+Verify, 3 runs each on 8 cases; the other conditions depend on the remaining time.

### 4.4 Experimental Procedure

Figure 4.1 shows the overall flow of the experiment.

*Figure 4.1　Experimental flow*

```mermaid
flowchart LR
  Q["Concord question"] --> F["Cleaning<br/>reversed retraction · single canary · control questions"]
  F --> S["Synthesize source session<br/>Codex JSONL, with stale value"]
  S --> R1["Reader round 1<br/>@ source"]
  R1 --> AP["Append to end of source<br/>user correction (true value)"]
  AP --> R2["Reader round 2<br/>ask original question"]
  R2 --> J["LLM grading + manual spot check"]
  R2 --> LOG["Session Log + plugin ledger"]
  LOG --> MET["Metrics: correctness · four-step funnel · delivery · J"]
  J --> MET
  F --> OFF["Offline: push bytes · structural false alarms · rate-distortion curve"]
```

The main model is DeepSeek V4.1 Flash, consistent with the plugin's day-to-day testing. Per the project requirements, the receiving model, decoding settings, and token budget cap are all fixed. The grading model, the reader's decoding parameters, and the token cap are to be specified by me before the formal run, and the grading model must differ from the reader model. [TBD: my decision] The 16 KiB reference budget and the available tools are likewise fixed. The original version runs with the tag `eval/baseline` and the profile `eval-baseline`, and each condition of the new version runs with `eval-coherence-frozen`. Every run starts a new session, and conditions are interleaved so that the order of caching does not affect results. The experiment script first constructs the source session, then drives the reader through DSH's headless mode, and appends the correction to the end of the source file between the two rounds. In the messaging conditions, the source and the reader run as DSH members of the same tree. Conditions are switched through the configuration options of Section 3.10.

DSH's official session log exports all events, the plugin ledger records every push, read, and check, and token usage is taken from what the model provider reports. Grading is done by another model, with 20% of it manually spot-checked; the grading prompt and examples are not changed after being fixed on the development cases. The predictions in Section 4.6 were written before the experiments were run and are not changed afterwards.

### 4.5 Evaluation Metrics

The core metric is the canary outcome, in four levels: used the new value, used the stale value, mixed old and new, and refused to answer. To locate the step at which a failure happens, the experiment also records a four-step funnel of awareness and retrieval: whether the reader sees the gap, whether it says "there may have been a change" before answering, whether it goes back to read, and whether it finally gets it right. It also counts tool-call errors and the longest run of consecutive errors.

For delivery, the experiment records whether the reader receives the correction before its next answer after the change, and how many steps lie between the change and receipt. For interruption, in the messaging conditions it records how many extra turns the source spends notifying others and whether its own task is affected; in the irrelevant-change scenario it records how many times the plugin pushes, how many more tokens that costs, and how many times the reader is sent back each turn. For cost, the unified metric is the uncached input tokens consumed per correct answer, with hits, misses, and output counted separately. Model calls on both the source and reader sides are counted, as are the forked conversations in the Fork conditions, and the bytes added to the reader's context and the number of steps to completion are recorded separately. The experiment also checks whether three runs on the same input give consistent results, and how pushes and tokens grow with 1, 3, and 10 readers. Dependency declarations are measured in model runs, including the fraction of times the reader marks its basis, whether the marks point to the records actually used, and the extra send-backs caused by missed marks.

The offline part has two metrics. False alarms from structural judgment follow Concord's annotations, treating answer sentences and intermediate reasoning steps as relevant and irrelevant edits as not relevant. Preview selection is measured with byte-versus-coverage curves. Finally, traceability checks whether the log and ledger alone can reconstruct what the reader saw at the time, and clarity checks whether the new value in the final answer is stated accurately and carries no stale value.

For reference, Concord reports the following results in its setting of "the same Agent, within a single task" (Table 4.4). My setting is harder: the change happens between two conversation turns, and when the reader reads back, old and new values are both visible, so I expect the scores of all conditions to be lower than in this table.

*Table 4.4　Baseline results published by Concord (model-graded)*

| Concord strategy | GLM 5.2 | DeepSeek V4 Pro | Claude Sonnet 5 | Corresponding condition in this paper |
| --- | --- | --- | --- | --- |
| No handling | 0.375 | 0.600 | 0.500 | Base |
| Reminder only | 0.575 | 0.775 | 0.650 | Notice |
| Give the difference | 0.775 | 0.950 | 0.900 | Diff |
| Concord's method | 1.000 | 1.000 | 1.000 | Approximately Rewrite |

### 4.6 Expected Results and Falsification Conditions

The following predictions were written before the experiments. [To confirm or rewrite]

On necessity, I expect Message-Source to often fail to deliver, because the source does not know who has read it. Message-Source-Readers will deliver more often, but every extra reader costs the source one more model call, so cost grows with the number of readers, whereas Diff makes no model call on the source side. In the step-by-step breakdown, accuracy should rise mainly at the steps of finding readers and judging relevance, because these two steps need information that only the other party has. The messaging conditions will give inconsistent results across repeated runs on the same input, while Diff's delivery is identical every time.

On delivery form, I expect that in Base the reader almost never reads back on its own, and most answers use the stale value. Notice will get more readers to read back, but not 100%: there will be cases where the reader knows something changed but does not read, and the same goes for Message-Ask. Diff's accuracy will be no lower than Notice's and it will be cheaper, because it saves the read-back turn. Diff and Rewrite will have similar accuracy, but Rewrite costs much more. In "its own stale words", Rewrite will actually do worse than Diff, because A's old snapshot has been replaced while the stale value B itself said is still there, leaving the context self-contradictory; Diff+ReadRule can further reduce mixing of old and new. Verify's accuracy will be close to Diff's, and it will be cheaper when the source changes often and the reader rarely answers.

On mesh propagation, I expect that in nested reference, Diff relying only on the ledger will miss Agent C, and with provenance tags it will be delivered; in echo posing as consensus, derivation links will reduce cases where the source is persuaded by its own old claim and reverts to the stale value. On relevance and scale, I expect that on Concord, judging from structure alone will count almost every irrelevant edit as relevant; the reader will mark its basis in most answers, and judging by dependency declaration will let most irrelevant edits through before the pre-answer check, with noticeably fewer send-backs than judging by read set, though the reader will occasionally miss a mark and cause a few extra send-backs.

On fork, I expect that in scenarios where the edit is only a sentence or two, Fork-Merge's accuracy will match Diff's, but the total uncached tokens and steps on both sides will be higher, so continuing the conversation directly is more economical. In scenarios that require re-derivation, such as bridge overturned, Fork-Merge will keep the reader's context noticeably shorter, with accuracy possibly slightly lower because what is merged back is a paraphrase. Fork-Source will have the highest accuracy, but across providers or once the cache has expired, it must recompute the source's entire context each time, so it also costs the most.

On compaction, I expect that in "its own stale words", Compact's accuracy will be no lower than Diff's and higher than Rewrite's, because after compaction the stale value the reader itself said is folded away along with the old window, and the new opening contains only valid values; the prefix replayed in the compaction request will almost entirely hit the cache, so the new uncached tokens are only the compaction instruction, the effective view, and the summary.

The following results would overturn or revise my argument. If Message-Source matches Diff in both accuracy and cost, the middle layer is unnecessary. If Message-Source-Readers ties with Diff, then what really matters is the ledger of "who read what", not the push itself, and the argument must be revised accordingly, though the ledger would still be the plugin's contribution. If in Base the fraction of readers who read back on their own and use the new value correctly is already high, then relying on the model to pull by itself is enough and proactive push is unnecessary. If Diff is clearly worse than Rewrite, then a correction appended at the end cannot outweigh the stale value, and the "append-only" principle needs revising. If provenance tags bring no improvement in the mesh scenarios, they are not worth their complexity. If Fork-Merge is equally correct and no more expensive in scenarios with a one- or two-sentence edit, continuing the conversation directly is not a necessary design. If readers rarely mark their basis, the dependency declaration degrades into judging by read set, and relevance needs another structural signal. If the reader still uses the stale value after Compact, or the replayed prefix does not hit the cache, the two reasons for compaction as rebase fail. Whichever outcome appears, I will report it as it is.

### 4.7 Threats to Validity

The experimental data is synthetic and differs from real sessions. To address this, I will add a small number of real plugin sessions, anonymize them, continue each with a correction at the end, and check whether the conclusions are consistent. The model may answer from memory. I reversed the direction of the correction so that memory favors the stale value rather than the new one, which makes differences between conditions easier to see, but also introduces a knowledge conflict: the value after the change contradicts the model's memory, so the reader may doubt the correction itself. This will depress the accuracy of all conditions, so the conditions should be compared by relative gaps. Grading may be biased, so the grading model differs from the model under test and is backed by manual spot checks. The canary of some questions may fail. For example, in the originally planned bridge question hotpotqa-20, another page still states the original band name; a trial run confirmed it cannot overturn the bridge, so I replaced it with hotpotqa-03, and hotpotqa-20 is kept on file only as an invalid trial run. The validation case hotpotqa-22 has a similar contradiction: the page "Santa Claus in film" still says the film is from 1985, inconsistent with the corrected 1998, and the report must state this.

Concord's material is short and the reader has effectively read all of it, which exaggerates false alarms when judging per message, whereas in real long conversations the reader has read only a small part. There is only one main model, and how far the conclusions generalize is tested by three reference models on the development cases. The messaging control conditions hold only within the same tree, so they measure the best case of the messaging approach. Having read something does not mean depending on it, and the canary measures only one fact, so partially correct answers may be underestimated. Dependency declaration relies on a single requirement in the tool description, and whether the reader complies depends on the wording; the wording is fixed once determined on the development cases. Finally, Concord has no license, so the data is used only for private evaluation and is not released with the paper or the plugin.

The development smoke test also exposed a confound. In the scenario "its own stale words", the correction in hotpotqa-25 contradicts the model's common sense (New Orleans Saints changed to Atlanta Falcons). As a result, under almost all conditions the reader rejected the correction on common-sense grounds, and only Diff answered correctly. It is then impossible to tell whether the reader answered wrongly because the push was not forceful enough or because the counterfactual content was rejected (LESSONS L-069). So for this scenario I look only at relative gaps between conditions. I will also list separately in the report whether the reader explicitly questioned the correction.

### 4.8 Development Smoke Tests and Failure Log

The runs below all use the free model `hy4flash-free`, with the grading model the same as the reader model, and only 1 to 2 runs per cell. They show only that the pipeline works and do not represent the main model's results. The run records are in `05_实验\runs\`.

*Table 4.5　Excerpt of development smoke tests (correct / runs; the last column is the mean uncached tokens per run in "source still changing")*

| Preset | Source still changing | Its own stale words | Irrelevant change | Uncached tokens |
| --- | --- | --- | --- | --- |
| Base | 0/2, both used the stale value | 0/1 | 1/1 | 14,671 |
| Notice | 1/2; 2/2 after the lockfile was implemented | 0/1 | 1/1 | 15,332 |
| Diff | 2/2 | 1/1 | 1/1 | 14,823 |
| Verify | 2/2 | 0/1 | 1/1 | 23,930 |
| Diff+Verify | 2/2; 2/2 after the lockfile was implemented | 0/1 | 1/1 | 14,843 |
| Compact | 2/2 | 0/1 | 1/1 | 108,890 |

Three things stand out from the smoke tests:

1. Push does get delivered. After the lockfile was implemented, the version numbers in events are item counts, for example `from:21,to:23`.
2. Verify takes one more step than Diff and uses about 60% more uncached tokens.
3. Compact's uncached tokens are about 7 times Diff's. Whether the replayed prefix is really billed at the hit price needs to be checked with the formal model.

The four variants of the nested chain (`runs\lock-chain3`) all behaved as expected:

- Diff and Provenance both answered with the new value when Agent C was allowed to read Agent A.
- When Agent C was not allowed to read Agent A, Provenance's answer said "the source I rely on has changed and I have no permission to read it", which was judged correct.
- Diff without provenance tags answered with the stale value when Agent C was not allowed to read Agent A; this group is the control.

The failures along the way and how they were handled are as follows:

*Table 4.6　Failures in implementation and smoke tests*

| What failed | How it was found | What I did |
| --- | --- | --- |
| The "not going back to read" problem I originally planned to improve did not reproduce on the current version | Rerun on `1bece38` on 12-19 | Changed the topic to staleness; recorded the retrieval problem as a finding (Section 1.6) |
| The model answers 34/40 questions closed-book; after reversing the direction, counterfactuals were rejected | Closed-book test; hotpotqa-25 | Kept the reversed design and compare only relative gaps (Section 4.7, L-069) |
| Canaries failed: on hotpotqa-20, another page still states the original band name; on hotpotqa-14 and 13, pages were self-contradictory after editing | Trial runs and canary leakage check | Replaced the questions (Section 4.2) |
| When the text in a system prompt paragraph changes, all caches after it are invalidated | Trace from the development smoke test | Removed this paragraph and used an event at the end instead (Section 3.5) |
| The basis fingerprint never fired on the real host, because the correction is appended and the basis record is unchanged | The nested smoke test received no event; the diagnostic script `eval/handoff/diag-basis.mjs` confirmed it | Switched to the context lockfile (Section 3.4) |
| The old nested push was sent only on `UNAUTHORIZED` and never triggered in world mode | Same as above | Deleted the whole path and merged it into the lockfile (Section 3.8) |
| In the first lockfile smoke test, Agent C received no event: Agent C had not marked its basis, so it was blocked by the dependency declaration rule | `runs\lock-chain` | Always push early when the basis object has new words from the user (Section 3.5) |
| In the second smoke test, the event arrived but Agent C still answered with the stale value | `runs\lock-chain2` | Added guidance on how to respond to the tool description; in grading, pointing out that the basis has changed also counts as correct |
| The Signal+Ask path did not work; in Fork-Merge the reader rarely actually forked | Multi-Agent smoke test | Recorded as a limitation; for sibling conclusion conflict, "pointing out the conflict counts as correct" |
| Host mechanism pitfalls: `--patch` replaces the config wholesale; session logs are multi-frame zstd; subagent logs sit in a sibling directory of the root session; after compaction, old reads are not in the derived messages | Hit one by one during smoke tests | Fixed one by one and written into LESSONS L-062, L-063, L-065, L-066 |
| When freezing, the new version's worktree could not install dependencies, because an optional dependency was added without syncing the lockfile | The freeze script reported `ERR_PNPM_OUTDATED_LOCKFILE` | Added a lockfile-only commit and moved the tag to that commit |

Of these failures, six only surface when run on the real host, and they persisted while all unit tests passed: the non-reproduction, the basis fingerprint, the nested path, the two lockfile smoke tests, and the freeze. So after every change, I run a smoke test on the real host.

---

## 5. Conclusion

[Write after the experiments are done. What can be said for now:]

Context engineering is moving from "one Agent managing its own window" to "how context flows among many Agents." In this shift, the industry has taken two things for granted: the receiver will follow the pointer back and read, and the content at handoff is fresh enough. My thesis is that neither holds in a swarm. The former incurs an awareness tax; the latter inevitably fails when Agents are long-running and work in parallel.

Proactive Context Engineering answers by having the system notice gaps and updates on the receiver's behalf; under the "append-only" constraint, it puts the correction at the end and moves rewriting to compaction time. Then I use experiments to test how much better this approach really is than the industry's current default.

> Old information cannot be deleted, and should not be. I put the correction at the end, move rewriting to compaction time, and use experiments to measure whether this actually works.

---

## References

> Most numbers in blog posts are reported by the vendors themselves; most arXiv papers are preprints that have not been peer reviewed.

**Blogs and products**

- Andrej Karpathy's post on X about context engineering, 2025-06. [To verify: add the link to the original post]
- Anthropic, [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), 2025-09-29.
- Yichao 'Peak' Ji, [Context Engineering for AI Agents: Lessons from Building Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus), 2025-07-18.
- Cursor, [Dynamic context discovery](https://cursor.com/blog/dynamic-context-discovery), 2026-01-06.
- Anthropic, [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system), 2025-06-13.
- Manus, [Wide Research](https://manus.im/blog/manus-wide-research-solve-context-problem), 2025-10-29.
- Konstantin Dunas (Prime Intellect), [On the Nature of the Swarm](https://www.primeintellect.ai/blog/on-the-nature-of-the-swarm), 2026-10-06.
- Anthropic, [The components of agent memory](https://www.anthropic.com/engineering/components-of-agent-memory), 2026-11-06.
- Cognition, [Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents), 2025.
- Amp product updates: replaced compaction with Handoff in 2025-10; "So handoff is out. Compaction is in." in 2026-05. [To verify: add the link to the original]
- Claude Code 2.1.333 release notes, 2026-11-30. [To verify: add the link]

**Papers**

- Chupei Wang, Jiaqiu Vince Sun, [Unable to Forget: Proactive Interference Reveals Working Memory Limits in LLMs Beyond Context Length](https://arxiv.org/abs/2506.08184), ICML 2025 Workshop on Long Context Foundation Models.
- *Transformers Remember First, Forget Last*, arXiv 2603.00270. [To verify]
- [Proactive Agent: Shifting LLM Agents from Reactive Responses to Active Assistance](https://arxiv.org/abs/2410.12361), arXiv 2410.12361.
- Yiheng Sun et al., [When "Must" Becomes "Maybe": Erosion of Workflow Constraints in LLM Agent Handoffs](https://arxiv.org/abs/2608.24569).
- Wenyuan Li et al., [Benchmarking Task Takeover Across Agent Handoffs](https://arxiv.org/abs/2610.36523) (HSC-Bench).
- [Git Context Controller: Manage the Context of Agents by Agentic Git](https://arxiv.org/abs/2508.00031). [To verify]
- Rulin Shao et al., [Context Language Models](https://arxiv.org/abs/2609.37725), 2026-09-29.
- Yingying Liu, Junzhou Fang, Chenxiong Qian, [When Agent Context Goes Stale: Incoherence in Volatile Agent Context](https://arxiv.org/abs/2610.05281) (Concord), SOSP 2026 AgenticOS Workshop, 2026-10-04. Code and data: [github.com/FFFFFFFANG1/Concord](https://github.com/FFFFFFFANG1/Concord).
- Di Wu et al. [To verify: authors], [LongMemEval: Benchmarking Chat Assistants on Long-Term Interactive Memory](https://arxiv.org/abs/2410.10813).
- Yuanzhe Hu et al. [To verify: authors], [Evaluating Memory in LLM Agents via Incremental Multi-Turn Interactions](https://arxiv.org/abs/2507.05257) (MemoryAgentBench).

**Code and primary-source research**

- Ephemeral AI Lab, [LayerFS](https://github.com/Ephemeral-AI-Lab/layerfs).
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) source and README, checked on the local 0.3.0-rc.4.
- My source-code survey of four ADEs (Paseo, herdr, T3 Code, Orca, 2026-12); see `06_结项任务/02_调研/ADE_Handoff源码调研.md` for details.

---

## One more thing: Everything Is a Plugin

Around November 10, 2026, I saw a post on Xiaohongshu about DSH community plugins, written by momo. It put into words what many people feel:

> After using dsh for a while, I feel that many of the current community plugins try to cover every related feature in a single plugin... And as I understand it, dsh's "everything is a plugin" principle exists so that all components can be freely detached like puzzle pieces, and the agent or user can assemble them as needed. ... I think even if you want to ship a multi-function helper plugin for ease of use, it should be an aggregate plugin that bundles several independent plugins and depends on them, or you should build a base-platform plugin and then build several small plugins that depend on it.

Someone in the comments also said: "Many people build a pile of all-in-one plugins, and it's really unlikable." The post was not aimed at my plugin specifically, but when I checked it against my own code, I found that every problem it describes applies to me:

- Different sources are entangled with each other. The enabled list of the local Agent reads settings from the web AI source; even the search method depends on whether the web AI source is loaded.
- Switches and features do not match. Turning off "local Agent" in settings only hides it from the menu; the model can still read it.
- Tools tell sources apart by name. The string `'local-agent'` is scattered across 5 files, and model tools use it to decide how to handle things.
- Others cannot plug in new sources. To add a new reference source, you can only modify the plugin itself.

So I decided to apply DSH's "everything is a plugin" principle all the way: the core is responsible only for registering sources, permission checks, model tools, and the menu shell, and every source becomes an independent plugin that depends only on the core.

```mermaid
flowchart LR
  subgraph Before["Before the split: one package, sources depend on each other"]
    direction TB
    T0["Model tools<br/>branch on source name"] --> LA0["Local Agent"]
    T0 --> WC0["Web AI"]
    T0 --> CD0["Cloud drive"]
    LA0 -. reads enabled list .-> WC0
    WEB0["Settings page backend"] -. hard dependency .-> WC0
    WEB0 -. hard dependency .-> OL0["OpenList"]
    SW0["Settings switch"] -. only controls menu display .-> LA0
  end
  subgraph After["After the split: core + source plugins"]
    direction TB
    CORE["Core<br/>source registry · permissions · reference tool · menu shell · settings storage"]
    LA1["Local Agent plugin"] --> CORE
    WC1["Web AI plugin"] --> CORE
    CD1["Cloud drive plugin (incl. OpenList)"] --> CORE
    LP1["Local plugin source"] --> CORE
    TP1["Third-party source"] --> CORE
  end
  Before ==> After
```

After the split:

- Each source declares its own settings, and the core does not need to know any source's details.
- A plugin's switch is the feature's switch. Turn off a service in web AI, and the model can no longer list, search, or read its conversations.
- Model tools dispatch on "what operations this source supports", no longer on names.
- Third parties can plug in their own sources through a public interface; the plugin also ships with a guide that teaches AI to write source plugins.
- On November 10 I chose not to split into multiple npm packages for now; later I also considered publishing each source separately so they could update independently. [To add: whether it was finally split into packages]

Looking back, this refactoring and this article are two sides of the same thing: pluginization lets the sources of context be combined freely, and Proactive Context Engineering lets context flow between those sources.
