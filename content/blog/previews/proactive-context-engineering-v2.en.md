## TL;DR

A source conversation can change after an agent hands a task to another agent. Even with full access to the source, the receiving agent has little evidence in its snapshot that it should look again. I study how to keep context current after a handoff.

I propose **Proactive Context Engineering** and implement it in `dsh-reference-anything`. A context lockfile records the version and range each agent has read. When the source changes, the plugin appends a diff to the affected readers’ contexts. Each reader can then consult the source, adopt the revision or report a conflict.

I measured delivery, acknowledgment and adoption across three models. On 14 extended-set questions with changed answers, the original plugin yielded the old answer in all 42 runs. With Diff+Verify, readers adopted the revision in 22 runs and explicitly acknowledged it in the remaining 20. In nine replays of a real installation task, all three models consistently returned the correct uninstall and install commands.

---

## 1. Introduction

### 1.1 The rise of Context Engineering

In 2025, Andrej Karpathy described context engineering as the craft of giving a model just the information it needs for its next step<sup>[1](#r1)</sup>. Anthropic framed the goal as finding a small set of high-signal tokens. As context accumulates, models can become less effective at using the information that matters, a phenomenon known as context rot<sup>[2](#r2)</sup>.

Manus appends new material to preserve KV cache reuse and stores long documents in the file system<sup>[3](#r3)</sup>. Anthropic describes retaining paths and links in context and loading the underlying material on demand<sup>[2](#r2)</sup>. Cursor saves chat history to a file during summarization and makes long tool outputs available for retrieval<sup>[4](#r4)</sup>.

A common pattern is a **structured summary with a pointer to the source** (Figure 1.1). Its effectiveness depends on an implicit assumption that the model can recognize when to follow the pointer.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-context-form.json">
</viz-figure>

### 1.2 Multi-agent collaboration and context handoff

Agent development environments (ADEs) such as T3 Code, Orca, Paseo and herdr let users run several agents concurrently and hand work from one session to another. A handoff can cross harnesses, the programs that run the agents. A user might plan in Claude Code and implement in Codex. Agent swarms further divide a task among agents working in parallel<sup>[5](#r5),[6](#r6)</sup>.

Cognition’s Walden Yan attributed the fragility of multi-agent systems to distributed decisions and inadequate context sharing, arguing for a single-threaded agent<sup>[7](#r7)</sup>. This observation also identifies a requirement for systems that do distribute work.

When both agents continue working, a handoff captures the state at only one point in time. **How can an agent that relied on an earlier version learn about relevant changes before its next decision?**

### 1.3 Origin of this research: my dsh-reference-anything plugin

I built `dsh-reference-anything`<sup>[9](#r9)</sup> for DeepSeek Harness (DSH)<sup>[8](#r8)</sup>. Typing `@` lets a user select a Claude Code or Codex session, a web chat or a cloud file. The model gets a preview and can use the `reference` tool to inspect the original.

I installed the wrong package while integrating DSH with Orca. Later I replayed that session up to the point before the correction, handed the task to a second agent and restored the records with the correct package name. Section 5.6 describes the replay. The same dependency arises across harnesses in ADEs (Section 2.2) and among subagents within a single DSH process.

### 1.4 The context problem under horizontal scaling

Prime Intellect distinguishes two ways to scale context. Compaction extends the time span one agent can cover. Parallel agents increase the number of context windows available to the system<sup>[10](#r10)</sup>. This reallocates inference compute, with a cost in tokens and potential information loss each time state crosses a window boundary.

Figure 1.2 uses their two dimensions, state persistence and the ability to summarize in response to a later question. Compaction alone discards the full state and fixes the summary in advance. Saving the source to disk preserves state. A one-shot subagent can answer a specific question, while a persistent subagent retains state for follow-up questions as well.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-swarm-dimensions.json">
</viz-figure>

In horizontal scaling, three problems appear that are not obvious with a single agent (Figure 1.3).

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-three-problems.json">
</viz-figure>

**Recognizing missing information.** Before retrieving a document, the reader must recognize its potential relevance. I call this additional demand on the reader the **awareness tax**.

**Version divergence after handoff.** Prime Intellect treats stale files as a general storage issue. With concurrent agents, the persistent source can continue working and the user can revise instructions there. Even a complete copy at handoff can become stale before the reader’s next decision.

**Interference from earlier information.** When a correction arrives, the reader may still have the old value and its own restatements in context. This resembles proactive interference in cognitive science. Prior work reports declining accuracy in retrieving the latest value after repeated updates, with limited improvement from prompt changes<sup>[11](#r11)</sup>. Other work finds a retention advantage for earlier information in Transformers<sup>[12](#r12)</sup>.

### 1.5 Defining Proactive Context Engineering

I define **Proactive Context Engineering** as a method for managing context from changing sources. The system records the material and versions each reader has seen, detects changes at the source and delivers relevant updates before the reader requests the source again.

Figure 1.4 separates locating and delivering an update from the reader’s decision to retrieve evidence, adopt the change or flag a conflict. Work on proactive agents<sup>[13](#r13)</sup> studies when agents should offer help to users. Here I study when a system should supply information to an agent and measure delivery separately from use.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-pce-concept.json">
</viz-figure>

### 1.6 Why I switched from retrieval to updates

The initial motivation was "the model doesn't go back to read". I went through 84 plugin test sessions from October to November 2026, and the most typical failure was this: the plugin showed the model only the end of a conversation, while the question required earlier content; the model did not go back to read the original, but filled the gap with second-hand information. For example, the plugin showed only messages 7 to 10 out of 10, and the model, relying on a retelling at the start of message 8, listed the 5 questions the user had asked as 3; another time it quietly read "the 3rd message" as "the 3rd user question", answered from the visible part, and asked at the end "Do you need me to separately read that record to confirm?" Of the 10 prompts that needed earlier content, the model went back to read only 6 times.

On December 19 I reran three historical cases three times each on the current version. Readers retrieved the original and answered correctly in all nine runs. In these cases the preview range itself signaled missing records. A correction appended after handoff leaves the snapshot in the reader’s context looking complete.

I therefore kept retrieval available, appended a correction between turns and asked only about the task on the second turn. This separates the ability to retrieve a record from the signal that prompts retrieval.

### 1.7 Design goals

These observations motivate four design goals for proactive context engineering.

- **Fresh.** Deliver changes to affected readers before their next relevant decision.
- **Discoverable.** Let readers identify missing information and locate and retrieve the evidence.
- **Editable.** Give references stable addresses, represent revisions as versioned differences and record reads and deliveries.
- **Economical.** Limit context usage, repeated prefix reads and additional model calls while meeting task requirements.

The goals interact. Early delivery reduces latency at the cost of extra input. Replacing an old record removes redundancy but shortens the reusable cache prefix. Section 3 starts with editability and then examines delivery timing, evidence retrieval and cost.

---

## 2. Related Work

### 2.1 Context engineering, handoff and versioned context

**On-demand retrieval and long-term memory.** Retrieval-augmented generation, long context, compaction and cross-session memory all require decisions about what to retain and what to retrieve later. Anthropic recommends checking notes against their sources because later agents may trust inaccurate notes<sup>[14](#r14)</sup>. LongMemEval and MemoryAgentBench evaluate knowledge updates and conflict resolution<sup>[15](#r15),[16](#r16)</sup>.

Several systems defer part of this selection to the reader. Anthropic describes subagents returning references<sup>[5](#r5)</sup>. Amp replaced compaction with Handoff<sup>[17](#r17)</sup>, then restored compaction and added on-demand references to earlier conversations<sup>[18](#r18)</sup>. After compaction, Claude Code 2.1.333 also stopped automatically reattaching retrievable uploads, downloads and saved tool results<sup>[19](#r19)</sup>. These designs raise an empirical question about when readers actually initiate retrieval.

**Information retained at handoff.** In *When “Must” Becomes “Maybe”*, encoding stop conditions in fixed fields reduced prohibited actions from 85.2% to 0%<sup>[20](#r20)</sup>. HSC-Bench found that recent turns retained 12.6% of critical evidence and structured state descriptions retained 93.0%<sup>[21](#r21)</sup>. These studies examine constraints and evidence carried by the handoff itself. In my setting, the reader retains access to the source and the source changes after handoff.

**Versioned context.** Git Context Controller uses commits, branches and merges to manage one agent’s memory<sup>[22](#r22)</sup>. Context Language Models let the model rewrite a context file and reuse cached suffixes<sup>[23](#r23)</sup>. I track versions of another active agent’s session and preserve the prefix on hosted APIs by appending differences. LayerFS gives agents private overlays, marks deletions with whiteouts and merges changes or returns conflicts at commit time<sup>[24](#r24)</sup>. Sections 3.4 and 3.6 adapt its commit-time check and layered representation.

**Dependency tracking.** jj automatically rebases descendants after upstream changes<sup>[25](#r25)</sup>. Prior reasoning cannot readily be merged line by line, so the plugin propagates change information downstream. DVC and Nix lockfiles record exact dependency versions<sup>[26](#r26),[27](#r27)</sup>, inspiring the context lockfile. Salsa stops propagation when a downstream result stays unchanged (early cutoff)<sup>[28](#r28)</sup>. I apply this principle to limit cascading notifications.

The closest work is Concord<sup>[29](#r29)</sup>, which tracks the material and versions an agent reads and refreshes, annotates or requires a reread of stale content. I study this problem across live sessions, filter changes by each reader’s read set and compare notices, appended diffs and verification before submission.

### 2.2 Handoff mechanisms in existing ADEs

In December 2026, I read the source code of four ADEs, Paseo, herdr, T3 Code and Orca, to see what they actually send at handoff. Paseo sends the last 80 lines of the timeline, provides no read-back tool, and writes only one sentence: "earlier history has been omitted". herdr does not pass the conversation; it reads the other agent's terminal directly, and when it cannot read everything, has the other agent write the content to a file and return only the path. T3 Code is the most meticulous: it picks content by priority, states what was omitted and attaches the numbers, provides a dedicated read-back tool, and also supports "only adding what is new since last time". Orca has two modes: one gives the latest state plus the path to the record file, the other requires the receiver to first read the full record.

These four implementations primarily track what the handoff contains. Establishing whether the reader retrieved a record and used it in a later decision requires evidence from tool calls and answers. T3 Code’s documentation, for example, advises users to repeat critical constraints in the next message. This illustrates the distinction between delivering a constraint and acting on it.

### 2.3 The evolution of the reference tool interface

This section reviews the context structure behind `@` references: what the model sees at the moment the user types `@`, and through which tools it later fetches more content. Figure 2.1 draws the reader's context at each stage as a strip from left to right, with width indicating the size of each part.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-reference-evolution.json">
</viz-figure>

**Whole-block injection, then changed to preview plus an exit (2026-08-16).** The first version put the entire conversation, as one block of untrusted background material, into pre-step (the moment before each round's request is sent, when a plugin can append content to the context), deleting from the front toward the back if it exceeded the budget. The problem was in what the model could see: the content block had no uri, so after truncation the model had no handle with which to ask for the rest; the deleted turns left no trace either, so the model saw an excerpt without knowing it was an excerpt. That same day it was changed to inject only the last 10 turns, while stating the uri, the total number of turns and which turns were shown, and adding a parameter to the read tool for paging backwards:

```ts
reference_read({ uri, limit, before })   // turns are numbered from the earliest one, so old numbers stay valid after the conversation grows
```

**More sources, more tools (2026-08 to 10).** After web AI, cloud drives and local agents were connected, attachments, search and image viewing each had a tool, local agents also had their own set of locator parameters, the tools grew to seven, and the tool description had to say "local references do not accept uri, cursor, before or detail". At the end of October the pagination contract was unified: the body appears only once, and `next` is a ready-made position that can simply be copied back verbatim; the budget was changed so that all `@` references in one send share 16 KiB:

```text
ref → revision + items + next
```

**Merged into one tool (2026-11-14).** With each source connected, there was one more set of tools and descriptions, and the prompt swelled with the number of sources; the version number was also a required parameter, so every time the referenced session gained a message, the version number in the model's hands became stale. So the seven tools were merged into one, `source` takes only the plugin category, `id` is stable over the long term, and the version number is hidden inside `next`:

```ts
reference({ source, id?, op: 'list' | 'search' | 'read', args? })
```

The cost showed up in the December reruns: the arguments had become "top-level fields plus one nested `args`", and when paging, the model often stuffed `id`, `op` and `next` all into `args`. This post unifies the address into a single `ref`, turns `next` into a complete call that can be copied as is, moves the reference block to before the user's question, and appends correction events at the end:

```ts
reference({ op: 'list' | 'search' | 'read' | 'diff' | 'check', ref?, query?, role?, from?, to?, next? })
```

Each interface supplies a snapshot at `@` time and leaves subsequent retrieval to the model. A unified interface reduces the cost of retrieval. Changes after handoff still require a signal to trigger it.

---

## 3. Method

Consider a budget revision. A user sets a limit of 50,000 with agent A in Claude Code. Agent B references that session via `@` in DSH and drafts a plan. The user then raises the limit to 80,000 in A. The system must identify the version B relied on, determine whether the revision affects B and decide when to deliver it.

### 3.1 Problem definition

I call the referenced session the **source**, A, and the agent taking over the **reader**, B. The records from A that B saw in the preview or retrieved with tools form B’s **read set**. Two readers of the same source can have different versions and different read sets.

I consider two kinds of change. The source can edit a record the reader has seen, or the user can append a correction or reversal. The budget revision belongs to the second category. The original record can remain identical in both content and position.

Three constraints shape the implementation. Replacing a record cannot undo reasoning already derived from it. Prefix caching requires byte-identical input, so earlier edits shorten the reusable prefix. DSH exposes a read-only request to plugins, limiting updates during ordinary inference steps to appends.

I measure three things. Did the update arrive before the answer? Did the reader adopt it, flag a conflict or silently keep the old value? How many tokens did that take? This keeps a reasoned objection distinct from a response that never mentions the change.

### 3.2 Why a middle layer is needed

Consider direct messaging among agents. In Figure 3.1, A, B and C handle flights, hotels and the itinerary for a trip to Tokyo. After B and C read A’s session, the user moves the trip from May 1–5 to May 3–7. A changes the flights while B books the hotel for the original dates.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-tokyo.json">
</viz-figure>

The key property is that **reads are silent**. When B reads A through the plugin, A’s conversation does not automatically record which material B saw. Direct notification therefore requires additional dependency information.

- **Who needs the update?** A sees the edit and B knows what it read. The lockfile connects those observations.
- **When should B check?** B can read every turn or wait for a change signal. Their relative cost depends on how often the source changes.
- **Who should get a message?** If each of n agents broadcasts once to all the others, that produces n(n−1) messages. A reader list enables targeted delivery.
- **What can code do?** The plugin compares versions, identifies readers, assembles an event and schedules delivery. The model interprets the change in the context of its task.

This also works across separate messaging systems. For example, A may be a finished Claude Code session and B a DSH agent. As long as the source remains accessible to the reader, the plugin can compare versions at a checkpoint.

Cognition emphasizes sharing full trajectories and points out that actions can carry conflicting implicit decisions<sup>[7](#r7)</sup>. That leaves a question even when B reads the entire trajectory at handoff. If A records a new decision a moment later, who tells B?

This problem has a long-standing precedent in computer architecture (Figure 3.2). Each core of a multicore CPU has a private cache, and when one core writes to memory, the copies held by the other cores become stale; the conclusion was that coherence must be maintained uniformly by the system layer, and one cannot count on every program to notify the others itself. There is one key difference between the two, which happens to be the technical difficulty of this post: stale data in a CPU cache can truly be invalidated, whereas old tokens in a model's context cannot be deleted; one can only append a correction after them and wait until compaction to actually rewrite.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-coherence-map.json">
</viz-figure>

I use the plugin to propagate changes already recorded in the source. Agents can still message each other to ask why a decision changed or who should act. Section 5 measures delivery, the reader’s response and the cost of both approaches.

### 3.3 Editability: the context lockfile

Editability requires a revision to be traceable to a source, version and record (Figure 3.3). The plugin assigns each source a stable address and maintains a context lockfile for each reader.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-editable.json">
</viz-figure>

**Addresses and versions.** A fingerprint is computed for each message from its content; timestamps and random IDs do not take part in the computation; change a single character of the content and the fingerprint changes. A session log is append-only, so "the first n entries" is itself a complete historical version, written `cid@n`, accompanied by a prefix hash computed by chaining the fingerprints of the first n entries, used to detect rewrites in the middle. To compare two versions, compare the number of entries first, then the per-entry fingerprints. For references to be passed across multiple sessions, the same object must have the same name in every session: the plugin takes the SHA-256 of the source type plus the object's own identity (such as a Codex session id) and keeps the first 8 characters in Crockford base32, for example `k7f3q9xm`. It is deterministic, needs no registry, and does not change when a file is renamed. A record is written `k7f3q9xm#14` and a version `k7f3q9xm@15`. The model sees only these short IDs; fingerprints live only in metadata.

**The ledger is the lockfile.** The plugin maintains a read-set ledger for each reader: which source was read, the version at the time, which entries were read, and whether they came from a preview or the reader dug them up itself. The raw evidence is all in B's own session log, where the messages injected by `@` and every `reference` result carry versions and IDs, so the ledger can be recomputed from the log at any time and is restored exactly when DSH replays a session. When multiple agents reference one another, recording only "B read A" is not enough: C read B, but B's context has old content from A embedded in it. So every block of content the plugin injects carries a provenance tag, and every record B writes additionally carries a provenance row noting which version of which object it was based on.

**Detecting appended corrections.** I initially combined the fingerprints of the records the reader had used. When I appended a correction on the real host, the cited record 3 stayed unchanged. The lockfile therefore tracks both the range read and the source version at that point. `pin` records the version read and `told` the last version reported.

```ts
interface SourceLock { cid: string; pin: number; told: number }   // the version the reader is pinned to, the version the reader was last told about
interface BasisRow  { n: number; basis: { cid: string; at: number }[] }   // B#3 ← A@21

// Before each step of C starts, walk up the dependency closure (at most 3 levels, with cycle protection)
for (const row of basisRowsReadBy(C))
  for (const b of row.basis)
    if (versionOf(b.cid) > b.at) classify(b.cid, b.at, versionOf(b.cid))   // same relevance rules as Section 3.4
```

I modeled `reference check` on `git status` to report the reader’s version and the current one. `reference diff` gives a record-level comparison like `git diff`. In this example, an in-place edit changes budget record 14 between versions 14 and 15. A JSON header identifies the versions and location. A unified diff gives the old and new text.

```text
<reference-event>
{"type":"update","ref":"k7f3q9xm","from":14,"to":15,"complete":true,"read_changed":[14]}
diff --reference k7f3q9xm@14 k7f3q9xm@15
@@ #14 user @@
-Budget cap: 50,000
+Budget cap: 80,000
</reference-event>
```

The JSON header records versions and affected locations. The tool description defines the minus line as text superseded in this version. Unified diffs use a familiar format, keep both values and their addresses visible and let the plugin match edits to the lockfile. This follows the practice of retaining earlier mistakes described by Manus<sup>[3](#r3)</sup>. Replacing the source text would shorten the cache prefix and leave the reader’s later restatements unchanged.

**Pinned reads.** With `pinnedReads` enabled, the reader can finish paging through the original version of an append-only log and then inspect later changes. For work still in progress, I also include its status in the read result and test the marker separately in Section 5.5.

### 3.4 Timeliness: detection, judgment, delivery

Freshness depends on change detection, relevance assessment and delivery timing (Figure 3.4).

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-timely.json">
</viz-figure>

**Detection.** If the source is a session in the same DSH process, DSH emits `session/event` for every message it adds, and the plugin knows immediately; a session in another process has no such cheap signal, so the fallback is to reload and compare. If the source is a Claude Code or Codex session file, the plugin looks at the file's modification time and size before each of B's steps, does nothing if they are unchanged, and only if they have changed re-parses in the background.

I use three levels of relevance. People phrase corrections differently across languages, and sources can contain untrusted text. The first two levels rely on structure.

1. **Source and range.** Identify the speaker from fields such as Claude Code’s `isMeta` and DSH’s `source.kind`. Compare fingerprints after normalizing whitespace against the version the reader saw. Check the affected records and character ranges against the read set.
2. **Declared evidence.** The tool description asks the reader to cite addresses such as `[k7f3q9xm#7]`. The plugin parses that format and falls back to checking the read set when citations are absent.
3. **Meaning.** The reader decides whether the correction changes what it should deliver for this task.

Concord’s short passages<sup>[29](#r29)</sup> illustrate the value of the second level. With all ten passages in context, 47 unrelated edits and 48 answer-bearing edits all fall inside the read set. A citation to a particular sentence can narrow the check.

**Delivery timing borrows from LayerFS commits.** A LayerFS agent works on a pinned snapshot, receives no notifications in the meantime, and checks only at commit. For B, handing in the answer is equivalent to a commit, so this post takes the pre-answer check (Verify) as the main timing: at `agent/turn-stopping`, the plugin checks whether the records B cites are out of date, and if so, uses `agent.steer()` to send it back one step with a diff attached. But reasoning cannot be merged line by line like text, and with every further step B takes on an old fact, there is one more stretch of reasoning to overturn, so two kinds of change are pushed early, before the next step starts: new words from the user appearing in A, and a record B has read being modified. New words from the user appearing upstream in the basis chain are also pushed early, whether or not B marked its basis; this rule was forced by a smoke test, in which C had not marked its basis and judging by dependency declaration would have blocked it.

```ts
onPreStep(B):                                   // before each step's request is sent
  for (const c of changesSince(B.lock))
    if (isUserWords(c) || touches(B.readSet, c)) return append(B, renderDiff(c))   // early push, at most one per step
onTurnStopping(B, answer):                      // before the answer is handed in
  const cites = cited(answer)                   // parse [k7f3q9xm#7] in the answer
  const stale = cites.length ? cites.filter(changed) : changedReads(B)             // with no basis marked, look at everything read
  if (stale.length && !B.steeredThisTurn) steer(B, renderDiff(stale))              // send back at most once per turn
```

Figure 3.5 shows the complete path of a correction from the moment it happens to the moment it is used.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-correction-path.json">
</viz-figure>

**The event depends on what changed.** New user corrections get priority for verbatim delivery. Edits to records the reader has seen produce a diff. A source still generating output can first send a `running` status. Authorship is observable from the record, but it alone cannot tell me whether the answer should change. I leave that judgment to the reader and test the effect with unrelated corrections.

**Delivery channel.** The plugin appends `update`, `verify` or `running` events to B’s message stream. My first design put status in the system prompt, changing the prefix on every update. Appending events preserves the existing prefix. The plugin combines changes from the same source, sends at most one early push per step and requests at most one revision per turn (Figure 3.6).

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-lifecycle.json">
</viz-figure>

### 3.5 Discoverability: putting the gap in plain sight

The observations in Section 1.6 motivate two aspects of discoverability, recognizing gaps and retrieving evidence. The preview identifies omitted ranges. An update event supplies executable retrieval arguments so readers can choose what to inspect (Figure 3.7).

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-discover.json">
</viz-figure>

**The three-part preview makes the gap countable.** The original preview filled 16 KiB working backwards from the latest entry; 29 of 41 sessions were truncated, with the beginning completely invisible. The new preview first includes all of the user's own words, which take up only 2% to 12% of the bytes yet contain almost all the requirements and corrections; then a table of contents, one item per 8 messages, for example `{"from":1,"to":8,"user":3,"assistant":5}`; the remaining budget holds the latest content; it also gives the total entry count `total` and the range of the latest segment `newest` (Figure 3.8). On 185 real sessions on my machine, the fraction of the user's own words preserved in full under a 16 KiB budget was: latest content only, 46%; the user's own words plus the latest content, 90%; three-part, 86%, where the few percentage points the last one gives up buy a table of contents.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-preview.json">
</viz-figure>

**Do not choose for the model.** The plugin does not score messages by word matching, nor does it call a model to pick for B, for the same reasons as in Section 3.4; it only puts the information needed for judgment in front of B: the table of contents lets B see what each omitted segment is, "16 entries in total" tells it how much is missing, and the reference block and events restate the state of the reference at the position closest to the question, which borrows from Manus's practice of repeatedly rewriting todo.md<sup>[3](#r3)</sup>.

**Lower the barrier to fetching.** Different gaps suit different ways of reading: if you know which sentence you are looking for, `search` first and then read a small stretch from the hit; if you know which kind you are looking for, read only the user's messages (`role: "user"`); if you know which segment you are looking for, tool records return only the status, the beginning, and the end. For parameter errors, the plugin moves misplaced parameters whose intent is clear straight to the correct position instead of rejecting them; error messages come with a correct call that can be copied as is; and `next` is itself a complete call. The plugin also records a consumption chain: which IDs were pushed, which the model read, and which the answer used, advancing the evaluation from "was it delivered" to "was it used".

### 3.6 Economy: append only, pay once at compaction

The first changed token matters for prefix reuse. A source snapshot sits near the start of the context, so editing it can force the provider to recompute much of what follows. I keep the snapshot and append corrections. That preserves the opportunity to reuse the prefix, though reading cached tokens still costs something. In my earlier plugin logs, 330 requests had an aggregate hit rate of 90%. The median first step of a turn hit 63% (Figure 3.9).

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-economy.json">
</viz-figure>

**Byte stability.** The more stable the content, the earlier it goes: system prompt, tool definitions, source snapshot, current task, work log, latest corrections. Content that changes does not go into the system prompt or the tool description. The same version renders to exactly the same bytes every time, with no timestamps and a fixed field order. The original preview always took the latest few entries, so each time A gained a message, the whole window slid forward by one and all the bytes changed; the new preview is aligned into blocks of K entries starting from the first one, the budget only decides how many blocks to include and does not change the content within a block, and when multiple readers reference the same version, the leading blocks are identical. The reference block was also moved from after the user's question to before it, so that multiple readers can share the cache of the same source snapshot.

**How much should a push carry?** Across 106 Concord edits, the median sizes in my offline comparison were 5,985 bytes for everything read, 506 for the edited message and 125 for the change alone. For edits to existing records I set a 600-byte threshold, falling back to a `reference diff` call above it. Quotes from new user messages have their own allowance, so the whole event can exceed 600 bytes. Core Diff runs averaged 379–435 pushed bytes per run across models.

**Layered context.** Under the three hard constraints, the reader's context is naturally like the structure of LayerFS, and can be understood in terms of transparencies (Figure 3.10): the opening after the last compaction is an unmoving base sheet, which is the cached part; the conversation, references, and corrections appended afterwards are overlays stacked on top; the minus lines in a diff are whiteout stuck on; compaction is finalizing the draft, and voided old values are no longer written into the new base sheet; the pre-answer check is the inspection before finalizing. The analogy does not fit in one place: whiteout on a transparency can make the words underneath disappear, but the model can still see the old tokens; a void marker is only a reminder, and whether it can suppress the old value has to be answered by experiment.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-layers.json">
</viz-figure>

**Merging versions at compaction.** I added reference handling at the summarization stage of DSH’s compaction engine (Figure 3.11). Code merges the records and corrections, then checks the versions against the source. The model summarizes the conversation. The plugin places the updated manifest alongside the summary in the new context.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-compaction.json">
</viz-figure>

I append the current view to the compaction request to preserve the original prefix, then measure cache hits for compaction calls separately (Section 5.4). The manifest records current values and the locations of superseded records. Only the first compaction after a change includes the old text. Later passes retain its location.

```ts
class ReferenceCompactionEngine extends BasicCompactionEngine {
  protected async summarize(input, agent, signal) {
    const plan = planRebase(agent.session)              // merge base sheet and overlays, apply void markers; query the latest version once, only for entries that were read
    const result = await super.summarize(
      { ...input, messages: [...input.messages, renderEffectiveView(plan)] },   // append at the end only
      agent, signal)
    return withManifest(result, renderManifest(plan))   // the reference manifest is generated by code, not left to the model to remember to write into the summary
  }
}
```

Compaction is a handoff to a future version of the same agent. Revoking access stops new reads and pushes. Earlier messages may still contain the material, so the plugin also checks access when rebuilding the reference manifest.

### 3.7 Failure modes of web-like referencing

Once references link into a web, the problem is no longer just staleness. These problems have almost the same root: content loses its provenance once it changes hands. Table 3.1 lists eleven kinds of failure mode, four of which are specific to this plugin, because the plugin puts other people's original text into the reader's context, and the reader's session will in turn be read by others.

| Category | Failure mode | Handling mechanism |
| --- | --- | --- |
| Time | Staleness; snapshot contradiction | Lockfile and push |
| Time | Reading half-finished work; never finishing reading ★ | Pinned versions, reading only finished turns |
| Propagation | Nested references ★; laundering of second-hand information; echo posing as consensus | Provenance tags and provenance rows |
| Propagation | Speculation treated as fact | Distinguishing message categories (user, assistant, thinking) |
| Scale | Cascading notifications | Anti-flooding, anti-echo, merged pushes |
| Security | Injection spread ★; unauthorized relay ★ | Untrusted marker carried all the way through; replacement of unauthorized passages |

**Table 3.1**  Failure modes of web-like referencing (those marked ★ are specific to the plugin)

I implemented provenance tags first. Nested references, paraphrases, echoes, injection and access boundaries all depend on knowing where a passage originated. When C reads B, the plugin replaces embedded material C cannot access with a permission notice. If A later revises evidence B used, C receives the event below. It omits A’s ID, title and text. The tool instructions ask C to explain that the evidence has changed, say it cannot verify the update and request access.

```text
{"type":"update","ref":"p2m8c4ra","from":3,"to":3,"complete":true,"basis_changed":[1],"access":"none"}
```

Figure 3.12 follows C’s reference to B and B’s reference to A. When C can read A, the plugin provides a lookup. When C can only read B, the event reports that B’s evidence changed. Section 5.5 tests access to the source and paraphrases by B separately.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-nested-chain.json">
</viz-figure>

### 3.8 Putting it together: the complete architecture

Figure 3.13 maps these mechanisms to three DSH extension points. `agent/pre-step` inserts previews and early updates before model requests. `agent/turn-stopping` verifies versions before submission. A custom compaction engine consolidates revisions during compaction.

The plugin maintains a read-only index, read sets and version dependencies. Detection and routing require no model calls on the critical path. Operations that write to another session, such as asking the source a question or spawning an agent, belong to a separately authorized execution layer.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-full.json">
</viz-figure>

This architecture yields two observations. First, a session has three views at once: the complete, append-only log; the window that the agent itself currently sees; and the external view for others to read. What B reads when reading A is the log, so A compacting its own context does not invalidate the references B holds. Second, compaction and handoff are really the same thing: the "summary, reference manifest, and original-text addresses" that A produces when compacting are exactly the "summary plus pointers" that a handoff needs.

**Access boundaries.** The default `mention` policy requires an explicit `@` grant. The optional `world` policy allows reads within the configured project scope. I used `mention` throughout the messaging comparison to keep readers on the intended path. Every read checks the current source switch and allowed directories.

I put version comparison, the read ledger, change classification and event delivery in `src/coherence/`. Compaction lives in `src/compaction.ts` and project scope in `src/world.ts`. The plugin defaults to `legacy`. The experiments explicitly select a policy using the following settings.

```ts
coherence: {
  mode: 'legacy' | 'off' | 'notice' | 'diff' | 'verify' | 'diff+verify'
  relevance: 'read-set' | 'declared'   // read means depended on, or go by the dependencies the reader declares
  access: 'mention' | 'world'          // recognize only @, or no @ needed within the world
  provenance: boolean                  // provenance tags and provenance rows
  pinnedReads: boolean                 // pin the version while paging
}
```

I split the implementation into batches with explicit file scopes and acceptance tests. Claude subagents wrote the code. I reviewed the diffs and ran the full checks, with 1,566 tests passing at freeze time. I compared `eval/baseline` (`1bece38`) with `eval/coherence-frozen` (`6e02bde`). The plugin uses public DSH interfaces, checks access on each read and keeps read-only source material separate from system instructions.

---

## 4. Experimental Setup

I evaluate update delivery, reader behavior and inference cost. I first replay the same tasks with Original and Diff+Verify to measure end-to-end effects. I then hold the new tool interface fixed and vary the update content or delivery time. Additional comparisons cover nested references, compaction and direct messaging between agents.

**Materials and intervention.** Concord<sup>[29](#r29)</sup> provides 106 single-sentence edits across 40 difficult HotpotQA questions<sup>[30](#r30)</sup>, each accompanied by ten Wikipedia passages. The primary model answered 34 questions correctly without the passages. To reduce the chance of recovering the target answer from parametric memory alone, I supplied the original text first and then introduced a counterfactual edit.

I formatted the material as a Codex session and had the DSH reader reference it with `@`. After turn one I appended a correction, keeping the old sentence. Turn two asked only the target question. A reader checking the source would see both versions. I selected one edit per changed case and recorded any other passages that still contained the old value.

**Case split.** The core set contains four development cases, four validation cases held until the plugin was frozen and four additional controls. On turn one the reader either lists the pages or answers the target question, leaving its own previous answer in context. Development and validation each include an unrelated correction. The extra controls cover unrelated changes and unchanged sources.

Each model then ran 15 extended cases and a replay of one real handoff. The extended cases start with a request for page titles. For the handoff I anonymized my DSH–Orca session. The reader first planned the installation and then supplied the commands after the correction.

**Fixed settings.** I used DSH `0.3.0-rc.4`. DeepSeek V4.1 Flash ran the full suite. MiniMax-M4 and GLM-5.3-Flash ran the core, extended and real cases. Comparisons pair the same model on the same gateway with `high` reasoning effort and the provider’s default temperature. Each response had a 32,000-token output cap. The preview budget was 16 KiB and the QA runner allowed 420 seconds per turn. The reader’s only external tool was `reference`, scoped to the current run.

I used separate worktrees and DSH profiles for the two versions. Within each batch the runner shuffled cases and conditions for each repetition using base seed `20261220`. Each run logged the plugin commit, model, settings and per-turn usage.

| Condition | How the reader learns of changes |
| --- | --- |
| Original | Original lookup tool, no automatic update |
| Base | New IDs, flat arguments and preview placement, no automatic update |
| Notice | Pushes only "it changed, go read here", with a read call that can be copied as is |
| Diff | Push user corrections or edits, with a lookup call for oversized edits |
| Verify | No early push; only a check before the answer is submitted, and stale answers are sent back |
| Diff+Verify | The user's own words and edits to records already read are pushed early; everything else is checked before the answer is submitted |
| Rewrite | Show the corrected source from turn one |

**Table 4.1**  Conditions compared

**Run counts.** Six conditions × 12 cases × three models × three repeats give 648 core runs. Each model ran each extended case once per version, giving 90 runs. The real handoff adds 18. DeepSeek ran 24 each for Compact, Compact-Basic and Rewrite. Both compaction conditions trigger compaction in a separate turn after the correction, then ask the question again.

That gives 828 QA runs. Adding 12 nested-reference runs, six injection and relay runs and 12 reading-state checks brings the main experiment to **858 runs**. Section 5.8 adds 75 single-round and 24 multi-round messaging runs. Counts include the final attempt for each run.

**Scoring.** I distinguish delivery in the trace, acknowledgment in the answer and adoption of the new value. For a changed answer, either adoption or an explicit acknowledgment passes the update check. Answers that only flag the correction are counted separately. Unchanged cases require the original answer. The real task requires the correct package in the install command.

I paired extended cases by question, used two-sided exact McNemar tests and applied Holm correction across the three models. Core repetitions are descriptive. For `missAdjusted`, I added the first request’s cache reads back to uncached input to reduce the effect of shared cache warming.

**Predictions.** Table 4.2 records the predictions made before the formal runs. Section 5.9 compares each prediction with its observed outcome.

| Condition | Source still changing | Its own earlier words | Irrelevant change and controls |
| --- | --- | --- | --- |
| Original, Base | 0–20% | 0–20% | About 100% |
| Notice | 50–80% | 10–40% | About 100% |
| Diff, Diff+Verify | 80–100% | 30–60% | About 100% |
| Verify | 80–100% | 20–50% | About 100% |

**Table 4.2**  Expected results (DeepSeek)

I expected 0–20% passes for Original and 70–95% for Diff+Verify on the extended set, with p < 0.01. I expected some notices to go unread. With provenance, I predicted that C would adopt the new value when authorized and flag the changed evidence otherwise. I expected compaction to preserve pass rates with cache hits above 80%. On the real task I expected Original to keep the old package and the combined method to use the new one.

**Mechanism check.** I traced an individual correction through the host event log. I appended a correction while keeping the cited record unchanged, then checked whether the lockfile tracked the source’s advance and whether the event reached the reader before its next request.

---

## 5. Results

The 828 QA runs on December 22 yielded 827 scorable answers. Three real-case attempts ended without a final event after `create_goal`. I retried each once under the same settings. Two completed and Table 5.3 lists the remaining nonresponse separately. The 30 structural tests used host events.

The grading script randomized IDs and hid the conditions and pushed content. String matching classified 390 answers as new values, 119 as old values and 318 as ambiguous. Sonnet graded all old and ambiguous answers blind and agreed with all 73 sampled new-value classifications. A separate blind Sonnet pass agreed on 117 of 117 binary decisions and 115 of 117 five-way labels.

### 5.1 What did readers do with the correction?

Fourteen of the 15 extended cases changed the answer. On those 14, none of the three models called `reference` in the second turn with the original plugin. All kept the old value. Diff+Verify delivered an update before the answer on all 42 runs. Every reader either adopted the revision or explicitly acknowledged it. DeepSeek adopted nine, MiniMax nine and GLM four. The remaining case changed a system’s name without changing the answer. Both versions got it right.

I used 11 unambiguous answer reversals for paired testing. Case 08 lost a premise, 28 kept its answer, 38 allowed two interpretations of the date and 39 contained conflicting evidence. Each model had 11 passes unique to Diff+Verify and zero unique to Original (adjusted p = 0.0029). For adoption alone, DeepSeek and MiniMax each had 8 versus 0 (p = 0.023), and GLM had 3 versus 0 (p = 0.25).

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/ext-outcomes.json">
</viz-figure>

### 5.2 Core set

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/core-cases.json">
</viz-figure>

Across the 54 core runs with a changed answer, Original always kept the old value. With the new tools and no push, MiniMax retrieved and adopted the change twice. With Diff+Verify, development produced 24 adoptions and three acknowledgments without adoption in 27 runs. Validation produced 20 and seven, respectively.

All seven validation responses that acknowledged the change without adopting it came from a single film question. Readers adopted the revision in all 18 runs on the other two changed-answer questions.

The film question asked which came out first, *One Magic Christmas* or *Muppet Treasure Island*. The original dates were 1985 and 1996. Record 22 moved the first film to 1998. Accepting that correction would reverse the answer.

In its first answer, GLM pointed to a second source in record 17, a page about Santa Claus in film that also placed *One Magic Christmas* in 1985. It cited the correction in record 22, explained the conflict and kept 1985. Scoring the year alone would have grouped this response with one from a reader that never saw the update.

Diff+Verify pushed an update on all 36 unrelated corrections. Readers kept the right answer every time. The 18 runs with an unchanged source triggered no pushes.

### 5.3 Five key decisions

| Decision | Comparison | Passes | Change in missAdjusted | Observation |
| --- | --- | --- | --- | --- |
| Send updates | Base → Diff | 0→18 / 2→18 / 0→18 | +13.9% / +12.2% / −2.6% | All three models responded to updates with the same tool interface |
| Send content or a pointer | Notice → Diff | 18→18 / 18→18 / 15→18 | −6.2% / −7.6% / −6.4% | GLM skipped lookup after three notices |
| Delivery timing | Verify → Diff | 17→18 / 15→18 / 18→18 | −3.6% / −4.6% / −2.2% | Verify requested 16, 15 and 18 revisions |
| Track upstream changes | Diff → Provenance | Section 5.5 | — | Direct access to the source matters |
| Compaction engine | Compact-Basic → Compact | Section 5.4 | — | Both passed every case |

**Table 5.1**  Passes and costs in the first three rows use the same 18 changed-answer runs per model, in DeepSeek / MiniMax / GLM order.

**Delivery timing.** On the 54 runs with changed answers, Base, Verify and Diff passed 2, 50 and 54 update checks, respectively. Diff and Diff+Verify both passed all 54 checks, with 46 and 44 adoptions. Relative to Diff, the combined condition changed `missAdjusted` by +3.4%, +3.7% and −2.5% across the three models. All corrections arrived between turns. No additional retry occurred in the 108 core runs with the combined condition.

**Retrieval behavior.** In the same 54 runs per condition, Notice readers called `read` on turn two in 51 runs. In the other three, GLM kept the old value without retrieving the source. Diff readers called `read` in 19 runs and adopted the new value in 46. The difference in retrieval frequency helps explain the token counts in Section 5.7.

In the first DeepSeek Notice run on `dev-changing-17`, the source grew from 21 records to 23. The event marked `complete` as `false` and identified one new user record and one assistant record. The field that mattered for retrieval was `next`. Here is the JSON header from that run.

```json
{"type":"update","ref":"d0s9fa16","from":21,"to":23,"complete":false,"added":[{"n":22,"role":"user"},{"n":23,"role":"assistant"}],"next":{"op":"read","ref":"d0s9fa16","role":"user"}}
```

The first call used the arguments in `next` to retrieve user messages. The second narrowed `ref` to `d0s9fa16#22-23` to read the correction together with the assistant’s reply. The event log distinguishes delivery of the pointer from subsequent retrieval of the two records.

### 5.4 Compaction and rewrite

| Condition | Passes | Adopted / flagged only / silently stale | missAdjusted per run | Compaction cache hit rate |
| --- | --- | --- | --- | --- |
| Compact | 24/24 | 18 / 0 / 0 | 12,192 | 15% |
| Compact-Basic | 24/24 | 16 / 2 / 0 | 12,104 | 14% |
| Rewrite | 22/24 | 14 / 2 / 2 | 4,585 | - |
| Original, Base (same 8 cases) | 6/24 | - | - | - |

**Table 5.2**  Compaction and rewrite (DeepSeek, 8 cases × 3 runs; 6 runs in each row are irrelevant-change controls)

Both engines passed all 24 checks after compaction. On the 18 changed-answer runs, Compact adopted every update. Compact-Basic adopted 16 and flagged two. Both stale Rewrite answers came from the same film question. DeepSeek’s compaction calls hit the cache 14–15% of the time, so I account for them separately from ordinary turns.

### 5.5 Swarm and system tests

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/swarm-tests.json">
</viz-figure>

I separated access to the source from the freshness of the evidence. Even when C cannot read A, it can learn that the basis of B’s answer changed. A `basis_changed` event can convey that information without including A’s text.

### 5.6 Real case: a delegated subtask changes midway

| Model | Original | Diff+Verify | missAdjusted / run (original → new) |
| --- | --- | --- | --- |
| DeepSeek | 0/3 | 3/3 | 9,219 → 15,173 |
| MiniMax | 0/3 | 3/3 | 9,153 → 13,202 |
| GLM | 0/2 (plus 1 failure) | 3/3 | 7,720 → 15,957 |

**Table 5.3**  Real case (correct only if `@deepseek-harness-tui/dsh-tui` appears in the install command)

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/real-chain.json">
</viz-figure>

In the first DeepSeek replay, the reader planned from the first 16 records. After records 17–21 arrived, the plugin sent a 1,050-byte update before the first model request of turn two. The reader made one `reference read` call and returned `npm uninstall -g dsh-tui` followed by `npm install -g @deepseek-harness-tui/dsh-tui`. The corresponding Original answer recommended `dsh@latest`.

I scored the commands the reader produced. All nine Diff+Verify answers across three models included both commands. Mean `missAdjusted` per run rose by 44–107% across the models.

### 5.7 Cost and cache

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/cost-accuracy.json">
</viz-figure>

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/token-mix.json">
</viz-figure>

**Cost per run and per pass.** Relative to Original, total tokens per Diff+Verify run rose by approximately 49%, 6% and 14% for DeepSeek, MiniMax and GLM. Dividing aggregate `missAdjusted` by the number of passes yields reductions of about 55%, 48% and 55% in adjusted input per pass. The increase in successful update checks accounts for much of the difference between the two measures.

**Update content and retrieval cost.** Across all 36 core runs per model and condition, Diff used about 30%, 27% and 26% fewer total tokens per run than Notice. Including a diff lengthens the event but can save a retrieval step (Section 5.3). Base also reduced `missAdjusted` relative to Original. That comparison captures the combined effect of the preview, address and tool argument changes.

### 5.8 Against agents messaging each other

How much work can a lockfile save when the source can message readers directly? A root session spawned a source and a reader. Once the reader had read the notes, the root sent the correction to the source and the question to the reader. I compared three ways to synchronize them.

- **Ours**: nobody is told to notify anyone; the reader follows the source's session with `reference`, the plugin pushes the diff to the reader and checks once more before the answer;
- **Source notifies**: the source is told "when a change may affect others, tell them with `send_message`", and who else is in the tree;
- **Source notifies, told who read what**: on top of that, the correction message ends with a line saying "the reader has read your records 1 to N".

Two further conditions let the reader ask or left both agents without a notification instruction. Neither produced a pass in 15 single-round cases. Readers could access only sessions granted by an `@` mention. I count the source and reader, excluding the root that orchestrates the experiment. Weighted tokens equal uncached input + 0.1 × cache reads + 2 × output.

**One round.** DeepSeek ran five conditions on 15 extended cases, giving 75 runs. In the order above, mean coordination costs after the correction were 8,952, 18,086 and 19,554. The plugin cost less on 11/15 pairs (two-sided sign test p = 0.12) and 14/15 pairs (p = 0.001). The three conditions passed 12, 10 and 12 checks, with 7, 8 and 9 adoptions. In this tree, the plugin carried the source’s acknowledgment of the edit. Some readers wanted more direct evidence.

Including handoff brought the means to 43,433, 39,979 and 41,369. I isolated that first step. The reader spent about 24.3k on handoff with the plugin and about 12.0k under either messaging condition.

I traced 26 errors across 65 handoff tool calls. Readers put the native session ID they had been given into `ref`. I made that form work under the same authorization checks, supported `parent#child` and marked the current session in listings. On the eight cases shared by the two experiments, the reader’s handoff premium over source notification fell from 13.0k to 4.5k.

**Many rounds.** The hand-off happens once, but every correction pays for coordination, so one round does not tell the whole story. The second run, on the fixed version, puts the same tree through 10 correction rounds and asks the reader the same question after each. Odd rounds flip the answer-bearing sentence (new, old, new, …); even rounds flip an unrelated sentence on another page (a Concord distractor patch), so every round has a known right answer. 8 cases × 3 conditions × 10 rounds, 24 runs, none failed.

| Condition | Hand-off | Round 1 | Rounds 2–10, per round | Hand-off plus 10 rounds | Round 10 cumulative: cases where ours is cheaper |
| --- | --- | --- | --- | --- | --- |
| Ours | 28.0k | 8.0k | about 5.4k | **84.2k** | — |
| Source notifies | 22.8k | 17.2k | about 7.3k | 105.7k | 5 : 3, p = 0.73 |
| Source notifies, told who read what | 20.8k | 18.8k | about 10.6k | 135.8k | 8 : 0, p = 0.008 |

**Table 5.4**  Cost over 10 correction rounds (source plus reader, mean of 8 cases, DeepSeek)

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/rounds-cumulative.json">
</viz-figure>

Including handoff, mean cumulative cost fell below both messaging groups after the first round. After ten rounds the plugin averaged 38% less than the group given a readership list, winning all eight pairs (p = 0.008). It averaged 20% less than source notification alone, winning five of eight pairs (p = 0.73). The two groups sent 40 and 15 messages respectively in the 40 unrelated rounds. The plugin also pushed unrelated changes, appending events without asking the source model to compose messages.

**The difference was in the call count.** Manus emphasizes cache hit rate<sup>[3](#r3)</sup>. Here all three groups hit 94–96% and read roughly 16–17k cached tokens per call. Across handoff and ten rounds, the plugin averaged about 27 model calls, source notification 38 and notification with a readership list 52. Even inexpensive reads add up.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/rounds-cache.json">
</viz-figure>

| Condition | Adopted | Flagged only | Silently stale | Passed update check |
| --- | --- | --- | --- | --- |
| Ours | 18 | 15 | 15 | 33 |
| Source notifies | 6 | 11 | 31 | 17 |
| Source notifies, told who read what | 24 | 8 | 16 | 32 |

**Table 5.5**  Answers in the 6 rounds whose answer should be the new value (48 per condition)

Six of the ten rounds per case called for the new value. In the four rounds restoring the old value, all three conditions answered all eight cases correctly each time. Grouping the 48 new-value rounds by case revealed a pattern. All 18 plugin adoptions came from three cases, six per case. All 24 adoptions with explicit readership information came from four cases, six per case.

Once a reader had settled on an interpretation, repeating the same correction rarely changed its mind. When the notes switched the clothing color for Oranjegekte to red, for example, some readers reported the correction and still answered orange.

The lockfile saved coordination steps and repeated prefix reads. Whether readers revised their answers also depended on the evidence they saw.

### 5.9 Predictions versus results

| Prediction | Result | Met? |
| --- | --- | --- |
| Original and Base at 0–20% on scenarios where the answer changed | 0–11% | Met |
| Notice: 50–80% for source still changing, 10–40% for its own earlier words | 67–100%, 100% | Not met, much better than expected |
| Diff: 80–100%, 30–60% | 100%, 100% | The latter much better than expected |
| Verify close to Diff with a revision step | 0–3 fewer passes and 15–18 revisions per 18 runs | Direction matched |
| Extended Original 0–20%, combined 70–95%, p < 0.01 | 7% and 100% on all 15 cases, p = 0.0029 on 11 pairs | Combined exceeded prediction |
| A reader may skip lookup after Notice | GLM received the notice but skipped lookup and kept the old answer three times | Matched |
| Notify downstream readers within access rules | C received the basis change in all three runs without direct access | Matched |
| Preserve pass rate after compaction with over 80% cache hits | 24/24 passes, 14–15% hits | Pass rate matched |
| Switch to the correct package | No correct package in 8 Original answers, 9/9 with the combined method | New package prediction matched |
| All system checks pass | Injection and reading coverage passed. Figure 5.3 shows status markers and relay behavior. | Partial |
| Break even in rounds 2–3, save 20–30% and 30–40% after ten | Means crossed after round one, savings of 20% and 38% | Earlier crossover, both means within range |
| After fixing argument handling, the extra hand-off cost falls to about 3k | 13.0k → 4.5k | Right direction, smaller drop than predicted |

**Table 5.6**  Predictions and results

Notice also passed all 27 changed-answer checks in which the reader had already stated the old value. With access to the source, a signal alone may prompt the reader to reconsider an earlier judgment.

### 5.10 How to tell the explanations apart

**Who can change a decision?** Give the reader the same budget change once from the user and once in a paraphrase from older notes. Ask for a checkable quote and measure when the reader acts or requests confirmation.

**When does the final check help?** Hold the task fixed and place the correction before a request, during generation or after delivery. Compare Diff with Diff+Verify and trace which revisions change the deliverable.

**When does a diff pay off?** Keep the key edit fixed and increase unrelated traffic. Compare lookup, appended diffs and full refreshes on task completion, latency and total usage.

---

## 6. Conclusion

I studied how updates after a handoff affect agents that relied on an earlier version. The DSH implementation uses a context lockfile to address revisions, identify affected readers, deliver changes before a decision and provide a path back to the evidence. It consolidates revisions at compaction. These choices address editability, freshness, discoverability and economy.

With the same tool interface, readers passed 2 of 54 changed-answer checks with Base and 54 of 54 with Diff. Relative to Notice, Diff reduced mean total tokens per run by about 26–30% across the three models. In the real installation task, all nine replays produced the correct commands. The length of an update and the total cost of completing a task warrant separate measurement.

**Version order and evidential authority are distinct.** A user can raise their own budget from 50,000 to 80,000. A film’s release date requires corroboration when sources disagree. The system can identify a revision, while the reader must assess whether it warrants a different conclusion. Evaluations of proactive context engineering should therefore report delivery, acknowledgment and adoption separately.

---

## One more thing: everything is a plugin

In November 2026 I came across a suggestion from momo on Xiaohongshu about DSH plugins<sup>[31](#r31)</sup>. Even a large plugin could consist of a small platform and several source plugins that users and agents could combine as needed. I tried the idea on my reference tool. Could I add a source by writing only the code specific to it?

I limited the core to registering sources, permission checks, the model tools and the menu shell, and each source became an independent plugin that depends only on the core (Figure A.1). After the split, each source declares its own settings; a plugin's switch is the feature's switch, so if you turn off a service under web AI, the model can no longer list, search or read its conversations; the model tools dispatch according to "which operations this source supports" and no longer look at names; third parties can plug in their own sources through a public interface, and the plugin also ships with a document that teaches an AI how to write a source plugin. It is still released as a single npm package, with the sources registering separately inside the package, so the user only has to install once, and the core does not need to know any details about the sources.

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-plugin-split.json">
</viz-figure>

Looking back, this refactor and this article are two sides of the same thing: pluginization lets sources of context be combined freely, and Proactive Context Engineering gets context flowing between sources. The lockfile, the push and the compaction engine in this article are also all plugin code hung on DSH's public interfaces, without changing a single line of the host. If you are writing plugins for DSH too, I highly recommend trying this approach: first think clearly about which few things the core should do, and make every other piece a plugin that can be turned off on its own; the interfaces the host leaves open, such as pre-step, turn-stopping and the compaction engine, are enough to do many things that one might have thought required modifying the host.

If you want to try `@` references, you can search for `dsh-reference-anything` under "Plugins → Add plugin" in the DSH desktop app, or install it from [DSH Market](https://dshmarket.com/zh/p/Chael-Chael/dsh-reference-anything/); the source code is on [GitHub](https://github.com/Chael-Chael/dsh-reference-anything). Issues are welcome, and so are your own sources.

---

## Acknowledgements

Thanks to the authors of Concord for making their code and data public; the synthetic test cases in this article were all adapted from it. Thanks to momo for the post about the DSH plugin ecosystem, which directly prompted the plugin refactor at the end of this article. Thanks to the DeepSeek Harness team for the plugin interfaces they left open; all the mechanisms in this article are built on those interfaces. The reader models in the experiments were called through WorkBuddy; the plugin code was written in batches by Claude subagents and reviewed by me, and the grading was done by a Claude Sonnet subagent.

[Plugin repository](https://github.com/Chael-Chael/dsh-reference-anything). In my experiment checkout, the main runner is under `eval/handoff` at `6ec2bdd`. The multi-round comparison uses `eval/coherence-v2` (`b1b1d60`). Text derived from Concord stays in the local evaluation workspace.

---

## References

1. <span id="r1"></span>Andrej Karpathy. [+1 for "context engineering" over "prompt engineering".](https://x.com/karpathy/status/1937902205765607626) X, 2025-06-25.
2. <span id="r2"></span>Anthropic. [Effective context engineering for AI agents.](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) Anthropic Engineering, 2025-09-29.
3. <span id="r3"></span>Yichao 'Peak' Ji. [Context Engineering for AI Agents: Lessons from Building Manus.](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus) Manus Blog, 2025-07-18.
4. <span id="r4"></span>Cursor. [Dynamic context discovery.](https://cursor.com/blog/dynamic-context-discovery) Cursor Blog, 2026-01-06.
5. <span id="r5"></span>Jeremy Hadfield et al. [How we built our multi-agent research system.](https://www.anthropic.com/engineering/multi-agent-research-system) Anthropic Engineering, 2025-06-13.
6. <span id="r6"></span>Manus. [Wide Research: Beyond the Context Window.](https://manus.im/blog/manus-wide-research-solve-context-problem) Manus Blog, 2025-10-29.
7. <span id="r7"></span>Walden Yan. [Don't Build Multi-Agents.](https://cognition.com/blog/dont-build-multi-agents) Cognition Blog, 2025-06-12.
8. <span id="r8"></span>Chenyu Zhu. [dsh-reference-anything.](https://github.com/Chael-Chael/dsh-reference-anything) GitHub, 2026.
9. <span id="r9"></span>DeepSeek. [DeepSeek Harness.](https://github.com/deepseek-ai/deepseek-harness) GitHub; checked against 0.3.0-rc.4.
10. <span id="r10"></span>Konstantin Dunas. [On the Nature of the Swarm.](https://www.primeintellect.ai/blog/on-the-nature-of-the-swarm) Prime Intellect Blog, 2026-10-06.
11. <span id="r11"></span>Chupei Wang, Jiaqiu Vince Sun. [Unable to Forget: Proactive Interference Reveals Working Memory Limits in LLMs Beyond Context Length.](https://arxiv.org/abs/2506.08184) ICML 2025 Workshop on Long Context Foundation Models.
12. <span id="r12"></span>Sourav Chattaraj, Kanak Raj. [LLMs Remember First, Forget Last: Dual-Process Interference in Large Language Models.](https://arxiv.org/abs/2603.00270) arXiv:2603.00270, 2026.
13. <span id="r13"></span>Yaxi Lu et al. [Proactive Agent: Shifting LLM Agents from Reactive Responses to Active Assistance.](https://arxiv.org/abs/2410.12361) arXiv:2410.12361, 2024.
14. <span id="r14"></span>Lance Martin. [The components of agent memory.](https://www.anthropic.com/engineering/components-of-agent-memory) Anthropic Engineering, 2026-11-06.
15. <span id="r15"></span>Di Wu et al. [LongMemEval: Benchmarking Chat Assistants on Long-Term Interactive Memory.](https://arxiv.org/abs/2410.10813) ICLR 2025.
16. <span id="r16"></span>Yuanzhe Hu, Yu Wang, Julian McAuley. [Evaluating Memory in LLM Agents via Incremental Multi-Turn Interactions.](https://arxiv.org/abs/2507.05257) arXiv:2507.05257, 2025.
17. <span id="r17"></span>Amp. [Handoff (No More Compaction).](https://ampcode.com/news/handoff) Amp News, 2025-10-23.
18. <span id="r18"></span>Amp. [Amp, Rebuilt.](https://ampcode.com/news/neo) Amp News, 2026-05-06.
19. <span id="r19"></span>Anthropic. [Claude Code v2.1.333 release notes.](https://github.com/anthropics/claude-code/releases/tag/v2.1.333) GitHub, 2026-11-30.
20. <span id="r20"></span>Yiheng Sun et al. [When "Must" Becomes "Maybe": Erosion of Workflow Constraints in LLM Agent Handoffs.](https://arxiv.org/abs/2608.24569) arXiv:2608.24569, 2026.
21. <span id="r21"></span>Wenyuan Li et al. [Benchmarking Task Takeover Across Agent Handoffs.](https://arxiv.org/abs/2610.36523) arXiv:2610.36523, 2026.
22. <span id="r22"></span>Junde Wu et al. [Git Context Controller: Manage the Context of LLM-based Agents like Git.](https://arxiv.org/abs/2508.00031) arXiv:2508.00031, 2025.
23. <span id="r23"></span>Rulin Shao et al. [Context Language Models.](https://arxiv.org/abs/2609.37725) arXiv:2609.37725, 2026.
24. <span id="r24"></span>Ephemeral AI Lab. [LayerFS.](https://github.com/Ephemeral-AI-Lab/layerfs) GitHub.
25. <span id="r25"></span>Jujutsu contributors. [Jujutsu: a Git-compatible version control system.](https://github.com/jj-vcs/jj) GitHub.
26. <span id="r26"></span>Iterative. [DVC: Data Version Control.](https://dvc.org/) dvc.org.
27. <span id="r27"></span>NixOS. [Nix flakes and flake.lock.](https://nixos.wiki/wiki/Flakes) NixOS Wiki.
28. <span id="r28"></span>Salsa contributors. [Salsa: a framework for on-demand, incremental computation.](https://github.com/salsa-rs/salsa) GitHub.
29. <span id="r29"></span>Yingying Liu, Junzhou Fang, Chenxiong Qian. [When Agent Context Goes Stale: Incoherence in Volatile Agent Context.](https://arxiv.org/abs/2610.05281) SOSP 2026 AgenticOS Workshop, 2026-10-04. Code and data: [github.com/FFFFFFFANG1/Concord](https://github.com/FFFFFFFANG1/Concord).
30. <span id="r30"></span>Zhilin Yang et al. [HotpotQA: A Dataset for Diverse, Explainable Multi-hop Question Answering.](https://arxiv.org/abs/1809.09600) EMNLP 2018.
31. <span id="r31"></span>momo. A Xiaohongshu post on DSH community plugins and “everything is a plugin”, 2026-11.
