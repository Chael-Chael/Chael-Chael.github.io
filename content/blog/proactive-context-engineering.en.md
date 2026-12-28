## Abstract

In an Agent Swarm, one agent’s findings often guide another agent’s work. Suppose A recommends a package and B writes the installation command. A then checks the project documentation and discovers it recommended the wrong package. The user’s requirements haven’t changed and B read every message at handoff, yet the command is already out of date.

**Proactive Context Engineering (PCE)** began as a small experiment while I was building the `dsh-reference-anything` plugin. I’m still developing PCE. I wanted to see whether **context propagation** could keep agents working in parallel up to date on each other’s findings. A context lockfile records the sources, versions and message ranges each agent has read. The plugin uses the type and timing of each change to decide which agents to notify and when. Before an agent delivers its answer, the plugin checks the versions of the records the answer relies on.

I replayed a real installation handoff in which I corrected the package name only in the original conversation. Across three models, none of the eight answers with the original plugin named the correct package, and one run returned no answer. PCE produced the correct command in all nine runs. In the 54 core runs requiring a changed answer, PCE delivered all 54 corrections. Agents adopted the new value 44 times and explicitly acknowledged the correction in the remaining ten.

With a simple update notice, agents adopted the new value in 44 of 54 runs, matching full PCE. Including the diff reduced the number of runs involving a lookup **from 51 to 21**.

Agents in a swarm often stay in sync by messaging each other. The source agent has to work out who needs to know, then write and send the message. **PCE moves that job from the agent to the harness**. A plugin forwards updates along the dependencies recorded at read time, so the source agent spends no reasoning or tool calls on notifications, and the swarm coordinates more efficiently. Compared with letting the source decide whom to notify, PCE reduced average total cost over ten rounds by **12% on DeepSeek, 58% on MiniMax and 57% on GLM**.

---

## 1. Introduction

### 1.1 Background: the rise of context engineering

In mid-2025, context engineering began to displace prompt engineering in discussions about building agents. Andrej Karpathy described the “delicate art and science” of filling a model’s context window with just the information it needs for the next step.<sup>[1](#r1)</sup> The user’s instructions, earlier messages and tool results all compete for space in that window. Anthropic’s formulation is to find “the smallest set of high-signal tokens.” Tokens are the units in which the model processes text. As more of them accumulate, models can get worse at using the material, a problem known as context rot.<sup>[2](#r2)</sup>

Several teams have converged on a way to limit what competes for that space. They store long documents outside the context window and give the model a way to retrieve them.

Manus treats the KV cache hit rate as the single most important metric for a production agent. The cache lets the model reuse earlier computation. To preserve it, Manus appends new information, moves long passages into files and keeps their paths in context.<sup>[3](#r3)</sup>

Anthropic recommends loading material just in time from lightweight references such as paths and links.<sup>[2](#r2)</sup>

Cursor saves the full conversation when it makes a summary and leaves the agent a reference to it. Long tool results also go to disk for retrieval on demand.<sup>[4](#r4)</sup>

For a handoff, this gives the receiving agent **a structured summary and a link to the original conversation** (Figure 1.1). The model can follow the link to fill in missing details. **What if it never looks back?** The receiving agent may miss a constraint that appears only in the original.

Even reading the entire conversation leaves one question open. After the handoff, the original agent may keep investigating, run tests and even reverse an earlier conclusion. How do those findings reach the agent that took over?

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-context-form.json">
</viz-figure>

### 1.2 From multi-agent development environments to Agent Swarms

These handoffs have become common in agent development environments (ADEs). Tools such as T3 Code, Orca, Paseo and herdr let people run multiple agents at once, switch between them, and hand one agent's progress to another.

Cross-harness collaboration is also increasingly common. A harness is the program that runs an agent, such as Claude Code or Codex. A single task might start with discussing the approach in Claude Code, move to Codex to write the code, and finally return to DeepSeek for a retrospective. In a swarm, systems such as Anthropic’s multi-agent research system and Manus’s Wide Research divide a task among agents working in parallel <sup>[5](#r5),[6](#r6)</sup>.

In *On the Nature of the Swarm*, Prime Intellect describes an Agent Swarm as a way to scale context horizontally.<sup>[10](#r10)</sup> Compaction summarizes earlier work so that one agent can keep working over time. Horizontal scaling gives each persistent agent its own context window. The system can process more material at once, but one agent’s findings still have to reach the others to inform their decisions.

Figure 1.2 compares handoffs along two dimensions. Does the original state survive? Can the summary respond to a question asked later? A summary made during compaction predates the next question. Saving the history preserves the state. A short-lived subagent can answer a specific question but disappears afterward. In the swarm architecture Prime Intellect describes, agents retain their state and remain available for follow-up questions.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-swarm-dimensions.json">
</viz-figure>

But even when agents can ask each other follow-up questions at any time, their contexts can still drift apart. As the system scales horizontally, three problems that are less apparent with a single agent come into focus (Figure 1.3).

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-three-problems.json">
</viz-figure>

**First, the receiving agent needs to know what it can look up.** As Prime Intellect points out, a file sitting on disk does nothing on its own. An agent may never learn that a file exists if the summary leaves it out. Even with a path, the model still has to recognize its relevance. I call the cost of noticing a gap, locating the source and retrieving it the **awareness tax**.

**Second, the source keeps changing.** Prime Intellect acknowledges that saved files can go stale but sets this aside as a problem that is not specific to multi-agent systems. I disagree on this point. Suppose A and B are debugging an installation. A suspects a permissions issue, so B starts checking the configuration. A then reproduces the error in a clean environment and discovers that it installed the wrong package. That finding naturally informs A’s next step. B may still be checking permissions one by one.

Keeping A alive means B can always ask a follow-up question. But what in the original log would tell B when to ask again? In Figure 1.3 the user spots the package error. B faces the same problem if A discovers it independently.

**Third, earlier conclusions persist.** The old name remains in the conversation. B may even have repeated it. Cognitive scientists call interference from earlier memories proactive interference. Studies of language models report similar patterns. Repeated updates can make the latest value harder to retrieve even with prompt changes,<sup>[11](#r11)</sup> and some transformers favor earlier information.<sup>[12](#r12)</sup>

Together, these problems determine whether new information changes the outcome. **When an agent revises an earlier judgment or receives new instructions, how can the system identify the agents that rely on the old information and reach them in time? How can we tell whether they adjusted their work in response?**

### 1.3 How improving @ references in DSH led me to track changes

When I first built `@` references, I focused on what the model could read at handoff. For DeepSeek Harness (DSH), DeepSeek’s official agent program,<sup>[8](#r8)</sup> I wrote a plugin called `dsh-reference-anything`.<sup>[9](#r9)</sup> If I plan a change in Claude Code and want to implement it in DSH, I can type `@` and select the earlier conversation. The model in DSH can then read our discussion. I also added support for local Codex sessions, web AI chats and files on cloud drives.

A conversation can run to hundreds of turns even when the next agent needs only a few lines. From August to December I revised the interface several times to keep the initial input short and make the original easy to retrieve. Each row in Figure 1.4 shows what the model received at one stage of that work, in request order from left to right.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-reference-evolution.json">
</viz-figure>

**August 16, 2026. A way back to the original.** The first version inserted the entire conversation as untrusted background just before a model request (`pre-step`). When space ran out, it dropped the earliest turns. The receiving agent had no indication that it was looking at an excerpt and no address for the original.

That same day I switched to a preview of the last ten turns, adding the source `uri`, total turn count and visible range. The receiving agent could use `before` to page backwards from a given position.

```ts
reference_read({ uri, limit, before })   // turns are numbered from the earliest one, so old numbers stay valid after the conversation grows
```

**August to October. Common pagination across sources.** Web AI, cloud drives and local agents brought separate tools for attachments, search and images. Local agents had their own addressing scheme. At seven tools I had to specify that local references would reject `uri`, `cursor`, `before` and `detail`.

By late October the tools returned the same result format. The text appeared once and the receiving agent could pass the position in `next` straight back. All `@` references in one message shared 16 KiB of preview space.

```text
ref → revision + items + next
```

**November 14. From seven tools to one.** Each new source added more instructions to the system prompt. Pagination required a version number that went stale whenever the source gained a message. I folded the seven tools into `reference`. The model selected a category with `source` and an object with a stable `id`. The version traveled inside `next`.

```ts
reference({ source, id?, op: 'list' | 'search' | 'read', args? })
```

**December. Simpler arguments.** In replays, the model often put `id`, `op` and `next` inside the nested `args` object. I moved the arguments to one level, replaced the address fields with a single `ref` and made `next` a complete call the model could copy. The interface below includes two operations I later added to check versions and inspect changes, `check` and `diff` (Section 3.3).

```ts
reference({ op: 'list' | 'search' | 'read' | 'diff' | 'check', ref?, query?, role?, from?, to?, next? })
```

**Installing the wrong package.** Until then I had concentrated on making it easier for models to look up the original conversation. An installation problem during my DSH integration with Orca prompted me to study how changes propagate between agents.

Agent A installed `dsh-tui` and started investigating 401 and 404 errors. I opened a second session, B, in DSH and used `@` to reference A’s conversation. I wanted B to take over the installation and work out why the requests kept failing.

Then I found the project on GitHub. The package name was `@deepseek-harness-tui/dsh-tui`. I pasted the link into A and asked, “Did we install the wrong package?” I followed up with “This is the official one.” That changed B’s first task. It needed to replace the package and see whether the errors persisted.

I had sent the correction to A. B had already read A’s conversation and had enough information to keep debugging. Even with a perfect retrieval tool, how would B know it was time to look again?

I had used `@` precisely so I could stop copying information between windows. Now I had to repeat the correction in B. The plugin already knew that B had read A. **Could I correct the package name once in A and have that correction reach B before it returned the installation command?**

### 1.4 From handoffs to proactive context engineering

Getting the correction to B was the first step. B also had to revise its command. That gave me a concrete test of **context consistency**. At delivery, the package in B’s command should match the one I last specified in A. More generally, I ask whether the information a receiving agent acts on at delivery still applies to its task.

I’ll call the conversation that B references the **source** (A) and the agent taking over the task the **receiving agent** (B). The same relationship exists within a single DSH process. A parent agent might start writing code based on a subagent’s preliminary findings. Further tests by the subagent reveal that the API returns a null value for some inputs. The parent needs to learn about that exception in time to decide whether to revise the code.

B could poll A for changes. Alternatively, A could send a message if it knew whom to notify. But an `@` read leaves a trace only in B’s session. The plugin that handles the read sees both endpoints, so it can record the dependency as soon as B reads A.

To replay the handoff, I had B plan the installation from the first 16 records in A, then appended records 17–21, including my correction. The plugin could detect five additions simply by comparing record counts. B could then decide which message changed the installation target and which steps to revise. Section 5.2 compares the resulting commands under both plugin versions.

As I added update notifications to `@` references, I began to see how the plugin and the agent could share the work. I call this approach **Proactive Context Engineering** (Figure 1.5). Agents can look up missing information on demand. For changes that agents cannot detect from their snapshots, the plugin routes updates along the dependencies recorded at read time.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-pce-concept.json">
</viz-figure>

What makes for good context engineering? Drawing on the engineering blogs and open-source projects I studied, I identified four properties.

- **Editable.** It should be possible to locate and correct an individual piece of information. When I change a package name, the receiving agent needs to know which record the correction supersedes so it can revisit the installation plan that relied on it. I drew on how DVC and Nix pin dependency versions in lockfiles<sup>[23](#r23),[24](#r24)</sup> and how Concord tracks what agents have read.<sup>[26](#r26)</sup>
- **Fresh.** An agent should have the latest relevant information before it makes a decision. A correction at delivery can still fix the command, but the agent has already spent time debugging the wrong package. LayerFS checks for upstream changes at commit time,<sup>[21](#r21)</sup> which inspired me to keep a final check at delivery.
- **Discoverable.** An agent should be able to tell what is missing and where to find it. A preview labeled “records 7–10” tells the agent that six earlier records are available to retrieve. Cursor keeps the full history available for lookup,<sup>[4](#r4)</sup> and T3 Code also marks omissions.
- **Economical.** Retrieving and updating context should use as little computation as possible while preserving the information the task requires. Ideally, changing a package name means sending just the change and reusing the computation for earlier messages and tool results. I drew on Manus’s analysis of KV caching and stable request prefixes.<sup>[3](#r3)</sup>

These properties can pull in different directions. Forwarding every new message gets corrections to the agent quickly but also brings in irrelevant material. Editing a package name in place is straightforward, yet it can invalidate the cache for a long conversation that follows. Section 3 describes how I made these trade-offs. Section 5 reports the results in the same order.

**Contributions**

1. I implemented cross-session context propagation in DSH, integrating dependency tracking, diff delivery and a final version check into the agent loop.
2. I designed controlled handoffs in which the source changes after handoff. The evaluation separates delivery, recognition, adoption and task correctness across 828 question-answer runs and 30 structural tests covering three models.
3. I compared the plugin with agent messaging on matched tasks, separating initial handoff costs from ten rounds of corrections to measure how model calls affect cumulative cost.

---

## 2. Related Work

### 2.1 Context engineering, handoff and versioned context

Prompt engineering, retrieval-augmented generation (RAG) and long context windows all help supply a model with the information it needs. Working across sessions adds a question of timing. Will information that was accurate at handoff still be current when a receiving agent acts on it? Anthropic points out that later agents will “read and trust” a mistake in a note and recommends periodically checking notes against the original records.<sup>[13](#r13)</sup> LongMemEval and MemoryAgentBench also evaluate knowledge updates and conflict resolution separately.<sup>[14](#r14),[15](#r15)</sup>

**Who decides what deserves a second look?** Amp took a particularly interesting route. It replaced compaction with Handoff,<sup>[16](#r16)</sup> then removed Handoff, brought compaction back and let a new conversation refer to an old one on demand.<sup>[17](#r17)</sup> Anthropic has subagents return references.<sup>[5](#r5)</sup> The Claude Code 2.1.333 release notes even spell out why uploads, downloads and saved tool results are no longer attached again after compaction. “Claude can read them again when it needs them.”<sup>[18](#r18)</sup>

On-demand retrieval saves repeated transfers when agents can tell what they need. PCE keeps that path and adds version checks for changes an agent cannot infer from an earlier snapshot.

**What would it mean to put context under version control?** Git Context Controller lets an agent manage its own memory with commits, branches and merges.<sup>[19](#r19)</sup> Context Language Models let the model edit the entire context as a file and reuse cached suffixes to bring down the cost.<sup>[20](#r20)</sup> The DSH plugin can append a message before a request goes out, while the hosted inference engine controls cache reuse. I therefore represent edits as versioned diffs and merge them at compaction.

**Which agents need a correction?** By the time I changed the package name in A, B had already written an installation plan using the old name. Suppose C then turned that plan into an installation script. The script could contain the wrong name even if C never read A directly. To identify the affected agents, the system needs to know which version of the material each step relied on.

DVC and Nix record exact dependency versions in lockfiles.<sup>[23](#r23),[24](#r24)</sup> I applied that idea to handoffs. The plugin records which messages B read from A and at what version. It can then trace C’s reference to B back to A. For the timing of the final check, I drew on LayerFS, which checks for upstream changes at commit time.<sup>[21](#r21)</sup> PCE checks once more just before an agent delivers its answer.

**How far should a change propagate?** The version control system jj automatically rebases descendant commits when an upstream commit is rewritten.<sup>[22](#r22)</sup> Salsa, an incremental computation framework, stops propagation when recomputing a result leaves it unchanged. It calls this early cutoff.<sup>[25](#r25)</sup> The key is that Salsa has already rerun the computation. B’s installation plan might be unchanged simply because B has yet to see the correction. PCE therefore follows the recorded dependencies back to A even when B’s text is unchanged, giving C a chance to check the package name before delivering the script.

### 2.2 A source-level study of handoff in existing ADEs

Tracking what a receiving agent has seen starts with identifying exactly what enters its context at handoff. During the experiments I examined the handoff implementations in Paseo, herdr, T3 Code and Orca. I compared what each sends, how it identifies omissions and which retrieval tools it supplies.

Paseo sends the last 80 lines of the timeline with a note that earlier history has been omitted. It supplies no tool for retrieving those lines. herdr reads the other agent’s terminal directly. If that leaves gaps, it asks the other agent to write a file and return its path.

Orca offers an instructive pair of options. One sends the latest state and the path to a log. The other asks the receiving agent to read the entire log first. T3 Code ranks the material, numbers the omissions and supplies a dedicated retrieval tool. It can even send just the additions since the last handoff.

**Who notices a change after handoff?** All four handoff paths I examined select material when work changes hands. Some also support retrieval on demand. Between handoffs, I found no mechanism in these paths that uses earlier reads to route a correction to the agents already working from that material.

Consider the package installation. Even if B follows Orca’s instructions and reads all 16 records available at handoff, I might post the correct package name in A only after B has started debugging. T3 Code can send just the new records at the next handoff. But if the installation plan looks complete, what would prompt B to look again? If it never checks, I have to repeat the package name in B. T3 Code’s documentation offers similar advice. “Still, repeat any critical constraint in your next message if you want to be sure.”

**PCE keeps checking source versions while the task is in progress.** When B references A, the plugin records which messages B saw and at what version. Before B’s next inference step, the plugin checks A for changes and delivers the new correction with its provenance. It checks again just before B returns the commands. I can correct the package name once in A, and B gets a chance to revise the relevant steps before delivery.

---

## 3. Method

### 3.1 Problem definition

To assess context consistency after a handoff, I start with two questions.

1. What did B see in A’s conversation?
2. If A uncovers new evidence or the task requirements change, does B’s earlier judgment still hold?

#### 1. Record the version and the set of messages B saw

Let A be an evolving source and B the receiving agent. Each read records the source identity, version `v` and set `R` of messages returned to B. At the next checkpoint, the system compares A’s current version with `v`, looking for both edits to records in `R` and additions to the conversation. The original records may be intact even if A has since revised its conclusion in a reply or received new instructions from the user. Each agent has its own position in the source. If B still has access, the plugin forwards updates with their provenance according to the rules in Section 3.4.

I call `R` the **read set**. It describes the evidence B received. To tell which evidence affected B’s decision, I examine the deliverable.

#### 2. Assess whether new information affects the deliverable

Suppose A finds that an API returns null when it receives an empty list. B needs to check whether its code can pass an empty list and, if so, whether it handles a null result. The installation task is simpler. I can compare the package name in B’s command with the one the user specified.

To match an update to the evidence B saw, the plugin needs to identify individual messages across different session logs. I first explain how it represents these messages, then examine editability, freshness, discoverability and economy.

### 3.2 A common representation for context

Representing conversation logs from different agents in a common format requires answering two questions.

1. Where does a reference point after compaction?
2. How can we identify human input across different log formats?

#### 1. Keep references tied to the conversation log

I follow the **Context as File** approach used by Manus and Cursor.<sup>[3](#r3),[4](#r4)</sup> Each reference points to a record in a conversation log. The log preserves the conversation history. A’s current context window may contain only a summary and the latest exchanges, while B’s permissions determine which records it can read. Even after A compresses the first hundred turns into a summary, B’s reference to record 17 can still point to the original message.

#### 2. Reuse the adapters that identify human input

When I first added support for local Codex and Claude Code sessions to `dsh-reference-anything`, I wrote an adapter for each log format. I reused both adapters for PCE.

The meaning of a user message varies by harness. For Codex, the adapter reads messages from `response_item` and uses user input events in `event_msg` to distinguish what the user typed from information the system added. Claude Code can put tool results inside `user` messages, so the adapter checks content blocks and filters out records marked `isMeta` and compaction summaries. DSH exposes messages and events through its runtime.

Adapters return ordered records with a number, role and text, preserving human-input flags where available. The same version comparison can then locate an edited message or identify a newly appended user correction.

### 3.3 Editable context: tracking dependencies in a context lockfile

To route a correction to the agents that relied on the old information, the plugin needs to answer four questions.

1. When the source changes, who needs to know?
2. What if the user adds a correction without editing the original?
3. If C saw only B’s answer, how can we trace it back to A?
4. How can an agent compare what it saw with the latest version?

#### 1. Track reads and notify only the agents affected

Consider the Tokyo trip in Figure 3.1. Wang asks A to book flights, B to book a hotel and C to plan the itinerary. He agrees on May 1–5 with A. B and C each call `reference` to read A’s conversation and use those dates for their own tasks. A’s conversation is the source. B and C are the receiving agents.

Wang later changes the dates to May 3–7 in A’s window. A rebooks the flights, but B’s hotel reservation still says May 1–5.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-tokyo.json">
</viz-figure>

A could message B and C directly after rebooking the flights. But how would A know whom to notify? When B and C read A’s conversation, the tool adds the results only to their own sessions. A receives no notification of either read. Its own log tells it the dates changed but gives it no way to identify who made plans around the old dates.

B and C could ask A on every turn, even if the dates change only once. Alternatively, A could broadcast each change to every other agent. One broadcast from each of n agents would take n(n−1) messages.

I put the PCE plugin in charge of notifications. Both requests go through the plugin, so it can record which messages each agent saw in A’s conversation. Before B and C each take their next inference step, the plugin checks the version of A’s log and appends the new dates to their respective requests. B can then revise the hotel booking and C can adjust the itinerary.

Would sharing the whole history at handoff solve this? Cognition makes the case for sharing full trajectories because actions encode decisions.<sup>[7](#r7)</sup> A hotel reservation encodes a decision about the dates. The full history can explain why those nights were booked. The later flight change still has to reach B.

Tracking the dependency in the plugin also works across separate messaging systems. For example, A may be a finished Claude Code session and B a DSH agent. At each checkpoint, the plugin first verifies that B still has permission to read A’s log, then checks the log for changes.

I use the plugin to propagate changes already recorded in the source. Agents can still message each other to ask why a decision changed or who should act. Section 5.4 compares the costs of the two approaches.

#### 2. Compare message fingerprints and log length

The package installation exposed a second problem. My first attempt combined the fingerprints of the records B had read. Editing one character would change the result. On a real session it never fired. When users change their minds in a chat, they tend to send another message. The original records stay intact.

In Figure 3.2 the plugin therefore records both the material B saw and how far A’s log had advanced. The first catches edits. The second catches additions.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-arch-editable.json">
</viz-figure>

**Addresses and versions.** `k7f3q9xm#17` points to message 17 in source `k7f3q9xm`. By contrast, `k7f3q9xm@18` identifies the whole conversation through message 18. One identifies a message, the other a snapshot. For an append-only log, taking the first n records reconstructs `cid@n`.

**Stable IDs.** A reference needs to identify the same object in every conversation. The plugin hashes the source type and its native identifier, such as a Codex session ID, with SHA-256. It takes the first eight characters of the digest encoded in Crockford base32. The result is deterministic, requires no registry and survives file renames. Each version also carries a prefix hash computed from the concatenated fingerprints of the first n messages to detect edits within the log. The plugin compares record counts first, then individual message fingerprints. It excludes timestamps and random IDs from the calculation.

#### 3. Link direct and indirect references in the lockfile

Every preview and `reference` result in B’s log carries a source, a version and record IDs. Replaying that log reconstructs which records B received in a preview and which it fetched later.

Now add C. It read B’s answer, which in turn relied on the old package name in A. To carry a correction through to C, the plugin tags each inserted block with its origin and records which source versions each of B’s messages relied on.

Borrowing the term from DVC and Nix, I call these records the **context lockfile**. `SourceLock` holds the version the agent pinned. `BasisRow` records the versions behind a particular message.

```ts
interface SourceLock { cid: string; pin: number; told: number }   // the version pinned by B, last version reported to B
interface BasisRow  { n: number; basis: { cid: string; at: number }[] }   // B#3 ← A@16

// Before each step of C starts, walk up the dependency closure (at most 3 levels, with cycle protection)
for (const row of basisRowsReadBy(C))
  for (const b of row.basis)
    if (versionOf(b.cid) > b.at) classify(b.cid, b.at, versionOf(b.cid))   // same relevance rules as Section 3.4
```

#### 4. Show changes by message and pin the version while paging

I modeled version comparison on Git. Like `git status`, `reference check` tells B where it stands. B has read through record 16, and the source has reached record 18. Then `reference diff` lists the changes by message. Here are the first two additions in the installation example. The first line gives the version range in JSON, followed by a unified diff. Both additions are new user messages, so every changed line starts with a plus sign.

```text
<reference-event>
{"type":"update","ref":"k7f3q9xm","from":16,"to":18,"complete":true,"added":[{"n":17,"role":"user"},{"n":18,"role":"user"}]}
diff --reference k7f3q9xm@16 k7f3q9xm@18
+#17 user  github.com/…/dsh-TUI Did we install the wrong package?
+#18 user  This is the official one.
</reference-event>
```

I chose this format for three reasons. Models often encounter unified diffs in code. Each line carries a location that maps back to the lockfile. And when an existing message changes, the minus and plus lines preserve both versions so B can see exactly which part no longer applies. This echoes Manus’s “Keep the Wrong Stuff In” principle.<sup>[3](#r3)</sup>

The JSON header gives only versions and locations. The tool instructions explain once how to interpret successive versions of the same record. When two distinct records contradict each other, B still has to resolve the conflict.

The source can keep growing while B reads it one page at a time. With `pinnedReads` enabled, the receiving agent can finish paging through the original version of an append-only log and then inspect later changes. For work still in progress, I also include its status in the read result and test the marker separately in Section 5.1.

### 3.4 Fresh context: detecting, filtering and delivering updates

Once we know who read what, three questions determine whether a relevant update arrives in time for the next decision.

1. How does the plugin detect a change?
2. Which changes should reach the receiving agent?
3. When can an update still change the agent’s plan?

Figure 3.3 traces an update from detection to delivery.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-arch-timely.json">
</viz-figure>

#### 1. Listen for session events and check files across processes

Within one DSH process the plugin listens for `session/event`, which fires on each new message. Across processes it falls back to reloading and comparing. For Claude Code and Codex session files I check the modification time and size before each of B’s steps. Only a change triggers a background parse.

#### 2. Filter by reads and citations, then let the agent judge relevance

The plugin filters changes by record structure, then lets the receiving agent interpret the content. This avoids maintaining lists of words like “correct” and “revoke” for each language. It also prevents text inside a record from passing itself off as a user instruction.

1. **Structure.** Fields such as Claude Code’s `isMeta` and DSH’s `source.kind` identify user messages. The plugin compares fingerprints after normalizing whitespace and checks the message and character ranges B received.
2. **Citations.** The tool asks B to cite its evidence in a fixed format such as `[k7f3q9xm#7]`. The plugin parses only that format. Without a citation, it treats the entire read set as a potential dependency, which means checking more records.
3. **Meaning.** B decides whether the change affects the current task. If A reports a failing test in its latest reply, B still has to determine whether the test exercises the code it is changing.

In Concord, all ten short documents fit into context. A read-set test alone would select all 47 irrelevant edits alongside the 48 answer-changing edits. Citations can narrow the scope.

**Update contents.** The plugin includes new user messages verbatim when they fit, taking up to the first 600 bytes of each message. For edits to previously read records it sends short diffs inline and supplies a `reference diff` call for larger changes. The plugin rechecks source permissions before reading or pushing.

#### 3. Push before inference and verify before delivery

My first choice was to check just before B handed over its answer, much as LayerFS checks a snapshot at commit time. But if B starts with the wrong package name, it can spend several calls investigating errors before that check runs. I moved the changes I could detect early to the next request and kept a final check at submission.

- **Push.** Before B’s next inference step, the plugin appends a diff for new user messages and for completed edits to records B depends on. New user messages further upstream also trigger a push, even when the receiving agent omits a citation.
- **New replies from the source agent.** Forwarding every step of A’s investigation would fill B’s context window with intermediate work. That cost grows as more agents work in parallel. While A is generating a reply, the plugin sends only a `running` status. B receives at most one such notice per source per turn.

  Once A finishes its turn, the default citation policy limits delivery to agents that have cited A. Under the read-set policy, any agent that has read A qualifies. Even if A has written several replies, B receives just one excerpt at the start of its next turn. The plugin takes up to 600 bytes from the beginning of a new summary if A already has one, or from the end of A’s last reply otherwise.

  The plugin filters updates using message roles, versions and references, with no extra model call. B decides whether the new information changes its plan and can follow the reference for more detail.

- **Verify** checks cited records at `agent/turn-stopping`. If a correction is still outstanding, `agent.steer()` attaches the diff and gives B one more step. A new reply from A alone does not interrupt delivery.

The pseudocode below covers new user messages and edits to records B has read.

```ts
onPreStep(B):                                   // before each step's request is sent
  for (const c of changesSince(B.lock))
    if (isUserWords(c) || touches(B.readSet, c)) return append(B, renderDiff(c))   // early push, at most one per step
onTurnStopping(B, answer):                      // before the answer is handed in
  const cites = cited(answer)                   // parse [k7f3q9xm#7] in the answer
  const stale = cites.length ? cites.filter(changed) : changedReads(B)             // with no basis marked, look at everything read
  if (stale.length && !B.steeredThisTurn) steer(B, renderDiff(stale))              // send back at most once per turn
```

Figure 3.4 follows one reference through a correction, from the @ reference to compaction.

<viz-figure data-src="/data/blog/proactive-context-engineering/story-correction.json">
</viz-figure>

### 3.5 Discoverable context: three-part previews and on-demand retrieval

When a conversation outgrows the preview, three questions guide how I help the receiving agent find the original messages.

1. What should fit in a 16 KiB preview?
2. How can an agent spot and retrieve missing messages?
3. Does a larger budget or a different selection rule preserve more user messages?

#### 1. Prioritize user messages and reserve room for a summary and index

A push covers additions and edits after handoff. Receiving agents still need to find material that already existed but was left out of the initial preview.

In an early test I asked the model to list every question the user had asked, in order. The preview showed records 7–10 of a ten-record conversation. The model found a recap at the beginning of record 8 and listed three questions. The user had asked five.

I first tried increasing the preview budget. The original preview worked backwards from the last message, with a default budget of 16 KiB. I tried doubling the budget on the same 41 sessions. At 16 KiB, 29 previews cut off the beginning of the conversation. At 32 KiB, 20 still did. The user’s original instructions were often in those first few messages.

User messages accounted for only 2–12% of the bytes in these sessions, so I gave them priority. All `@` references in one request share 16 KiB. If a source fits its allocation, the plugin returns every record and skips the index. Otherwise it selects material as follows.

1. **User messages.** Keep the newest complete user messages within half the source budget.
2. **Existing summary.** If present, use the latest summary as an overview, capped at a quarter of the source budget and 3,000 Unicode code points.
3. **Index and recent dialogue.** Group records in blocks of eight starting at record 1. Fit consecutive blocks from the end and index earlier ranges by role, allowing up to 2,048 bytes for the index. When space is tight, shorten the index first, then drop older user messages and shorten the summary if necessary.

#### 2. Find gaps in the index and retrieve messages by range or keyword

Selection gives user messages priority. Presentation preserves chronology. The plugin merges those messages with recent dialogue, deduplicates them and sorts by record number in `records`. An optional overview precedes these messages. `newest` identifies the continuous tail, while `index` describes earlier ranges separately. This twelve-record example shows the JSON inside `<references trust="untrusted">` in the model request.

```json
{
  "refs": [{
    "ref": "k7f3q9xm", "kind": "local-agent", "title": "Purchase plan",
    "version": 12, "total": 12, "state": "done",
    "newest": {"from": 9, "to": 12},
    "records": [
      {"n": 3, "role": "user", "text": "Budget is 50,000."},
      {"n": 5, "role": "user", "text": "Two weeks for the work."},
      {"n": 9, "role": "user", "text": "List shipping separately."},
      {"n": 10, "role": "assistant", "text": "Shipping is listed separately."},
      {"n": 11, "role": "user", "text": "Confirm delivery."},
      {"n": 12, "role": "assistant", "text": "Delivery confirmed."}
    ],
    "index": [{"from": 1, "to": 8, "user": 3, "assistant": 5}]
  }]
}
```

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-preview.json">
</viz-figure>

Suppose the task is to check all purchase requirements. The index counts three user messages in records 1–8. Only records 3 and 5 appear as user messages in that range in `records`. The receiving agent can infer that one is missing and request just the user messages from this range.

```ts
reference({ op: "read", ref: "k7f3q9xm#1-8", role: "user" })
```

The plugin can build this index by counting records, without keyword rankings or a separate model call. Borrowing from the way Manus keeps refreshing todo.md,<sup>[3](#r3)</sup> I restate the current reference status close to the question.

In the purchase example the index gives the receiving agent a range. Sometimes the only clue is a phrase or a speaker. For a remembered phrase it can `search` and read a few records around the match. To list every question the user asked, it can request `role: "user"`. For long tool output it can start with the status, beginning and end.

For pagination, `next` is a complete call the receiving agent can copy. The plugin moves misplaced arguments when their intent is clear and supplies a working example on errors. I log the record IDs sent in updates and returned by reads, then compare them with citations in the answer. These logs let me measure delivery, retrieval and citation in Section 5.

#### 3. Compare budgets and selection rules on the same sessions

To separate the effects of budget and selection, I read 186 local Claude Code and Codex sessions and selected the 131 whose full previews exceeded 8 KiB. I compared three ways to fill the preview. For each session, I measured the fraction of user messages that appeared in the preview. If the preview showed 8 of the user’s 10 messages, coverage was 80%. A partially displayed message counted once.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-preview-coverage.json">
</viz-figure>

| Preview budget | Newest first | User messages first | Three-part preview |
| --- | ---: | ---: | ---: |
| 8 KiB | 33.7% | 81.8% | 77.0% |
| 16 KiB | 54.3% | 91.7% | **88.6%** |
| 32 KiB | 71.0% | 96.2% | 95.9% |

**Table 3.1**  Mean user-message coverage across the same 131 sessions. The original summaries included only sessions that exceeded each budget. I estimated the means above by counting sessions that fit in full as 100% covered. At 16 KiB, for instance, the three-part preview covered 86.4% of user messages on average across 110 long sessions. Including the other 21 that fit in full brings the mean to about 88.6%.

With the newest messages first, raising the preview limit from 16 to 32 KiB increased mean coverage from 54.3% to 71.0%. At 16 KiB, the three-part preview reached 88.6%, beating the original strategy by 17.6 percentage points on half the budget.

**Why 16 KiB?** Increasing the three-part preview budget showed diminishing returns on these sessions. Raising the limit from 8 to 16 KiB increased mean coverage from 77.0% to 88.6%, a gain of 11.6 percentage points. Going from 16 to 32 KiB added twice as much space but raised coverage by only 7.3 points, to 95.9%.

The model processes every extra message in the preview on the first request. A message can save a lookup only if it contains information the agent would otherwise have to retrieve. I kept the default 16 KiB limit for both plugin versions in the handoff experiments and left the rest available on demand.

**Why choose the three-part preview at 88.6% coverage over the user-first strategy at 91.7%?** Both strategies prioritize user messages. The three-part preview also reserves space for a summary and an index. Mean coverage was 3.1 percentage points lower. I kept the index because it lets the receiving agent tell whether any user messages are missing.

In the purchase example, the agent can see a budget of 50,000 and a two-week deadline. If I ask for every purchase requirement, those two messages alone give it no way to tell whether the list is complete. The index counts three user messages in records 1–8, but the preview shows only two of them. The agent now knows that one is missing and where to look for it.

### 3.6 Economical context: appending corrections and merging versions during compaction

To avoid repeating computation when synchronizing context, I considered three questions about how to handle updates.

1. How can the next request reuse the KV cache after an update?
2. How much of the source should an update carry?
3. When should old and new versions be reconciled?

#### 1. Keep the prefix stable and append corrections

After a lookup, the next model request includes the retrieved records, the earlier conversation and previous tool results. The KV cache lets the model reuse computation for an identical prefix. The earlier a change occurs, the longer the suffix that needs recomputing.

Across 330 requests from an early version of the plugin, the aggregate cache hit rate was 90%. When I looked at just the first request of each turn, the median was 63%. To see how much of the prefix could be reused across turns, I compared consecutive requests and looked for the first difference.

I used to put the source’s status in the system prompt. When A finished a response, the status went from “generating” to “done.” Even if those were the only words that changed for B, the shared prefix ended there. The model might have to recompute the entire source snapshot, conversation and tool results that followed.

Editing a package name near the beginning of the request would have the same effect. I now append status changes and corrections to B’s message history. I merge versions at compaction, when the history needs rewriting anyway.

The last row of Figure 1.4 shows the layout I chose for DSH. Each request contains the system prompt, tool definitions, source snapshot, current task, work log and latest corrections, in that order. Placing the snapshot before the user’s question gives two agents of the same version a chance to reuse the same prefix even when their questions differ.

**Fixing block boundaries in the preview.** When I took the most recent messages, adding one record at the end could drop the first one and shift every other record. I now group records in blocks of eight starting at record 1 (Section 3.5). The budget determines how many blocks fit. Each block has a fixed field order and no timestamps.

The plugin appends `update`, `verify` and `running` events to B’s message history. It combines changes from one source, pushes at most once per step and requests at most one revision per turn.

#### 2. Send short diffs inline and fetch long ones on demand

Across 106 Concord edits, the median sizes in my offline comparison were 5,985 bytes for everything read, 506 for the edited message and 125 for the change alone. For edits to existing records I set a 600-byte threshold, falling back to a `reference diff` call above it. Quotes from new user messages have their own allowance, so the whole event can exceed 600 bytes. Full PCE runs on the core set averaged 379–432 pushed bytes per run across models.

#### 3. Merge versions and rebuild the reference list during compaction

Appending corrections preserves the prefix but leaves multiple versions in the conversation. Compaction provides a natural point to reconcile them. I added reference handling at the summarization stage of DSH’s compaction engine (Figure 3.6). Code merges the records and corrections, then checks the versions against the source. The model summarizes the conversation. The plugin places the updated manifest alongside the summary in the new context.

<viz-figure data-src="/data/blog/proactive-context-engineering/story-compaction.json">
</viz-figure>

I append the current view to the compaction request to preserve the original prefix, then measure cache hits for compaction calls separately (Section 5.4). The manifest records current values and the locations of superseded records. Only the first compaction after a change includes the old text. Later passes retain its location. This keeps later summaries from repeatedly quoting obsolete values.

**Compaction engine.** I override only the default engine’s `summarize()` method.

```ts
class ReferenceCompactionEngine extends BasicCompactionEngine {
  protected async summarize(input, agent, signal) {
    const plan = planRebase(agent.session)              // merge base sheet and overlays, apply void markers. Query the latest version once, only for entries that were read
    const result = await super.summarize(
      { ...input, messages: [...input.messages, renderEffectiveView(plan)] },   // append at the end only
      agent, signal)
    return withManifest(result, renderManifest(plan))   // the reference manifest is generated by code, not left to the model to remember to write into the summary
  }
}
```

Compaction is a handoff to a future version of the same agent. Revoking access stops new reads and pushes. Earlier messages may still contain the material, so the plugin also checks access when rebuilding the reference manifest.

### 3.7 Overall architecture

Integrating these mechanisms into DSH raised three implementation questions.

1. Where does the plugin enter the DSH lifecycle?
2. What can run automatically and what needs separate permission?
3. How can someone reproduce the two plugin configurations?

#### 1. Use one lockfile across inference, delivery and compaction

The plugin uses the same context lockfile at three points in the DSH lifecycle (Figure 3.7). Before a request goes out, `agent/pre-step` inserts the preview or appends an update. When B is ready to answer, `agent/turn-stopping` checks again. When the conversation fills up, a custom compaction engine merges the corrections into the next context.

<viz-figure data-src="/data/blog/proactive-context-engineering/fig-arch-full.json">
</viz-figure>

#### 2. Check read permissions and require separate authorization for writes

Indexing, version comparison, tracking which agents read each source and delivering a diff all run in code. An ordinary push needs no extra model call. The plugin reads sources without writing to them. Asking A a question on B’s behalf or spawning a new agent belongs to a separately authorized execution layer.

The default `mention` policy requires an explicit `@` grant. The optional `world` policy allows reads within the configured project scope. I used `mention` throughout the messaging comparison to keep agents on the intended path. Every read checks the current source switch and allowed directories. The plugin passes source text as untrusted material, separate from system instructions.

#### 3. Pin the code revision and select the runtime policy explicitly

I put version comparison, the read ledger, change classification and event delivery in `src/coherence/`. Compaction lives in `src/compaction.ts` and project scope in `src/world.ts`. The plugin defaults to `legacy`. The experiments explicitly select a policy using the following settings.

```ts
coherence: {
  mode: 'legacy' | 'off' | 'notice' | 'diff' | 'verify' | 'diff+verify'
  relevance: 'read-set' | 'declared'   // read means depended on, or go by the dependencies the receiving agent declares
  access: 'mention' | 'world'          // recognize only @, or no @ needed within the world
  provenance: boolean                  // provenance tags and provenance rows
  pinnedReads: boolean                 // pin the version while paging
}
```

**Implementation and testing.** I split the implementation into batches with explicit file scopes and acceptance tests. Claude subagents wrote the code. I reviewed the diffs and ran the full checks, with 1,566 tests passing at freeze time. I compared `eval/baseline` (`1bece38`) with `eval/coherence-frozen` (`6e02bde`). These two builds form the basis for the handoff experiments below.

---

## 4. Experimental Setup

### 4.1 Design and controls

Could I correct the package name once and have the change reach the receiving agent? To test this, I split the installation handoff into two turns. B first inspected the source and drew up a plan. Between turns I corrected the package name in the source alone. On the second turn I asked for the commands without mentioning the change or asking it to look again.

A wrong command could mean the tool was hard to use or the receiving agent had no reason to check. I compared four conditions on the same tasks (Figure 4.1). In the figures, “tools only” and “notice only” refer to the two intermediate conditions. The components listed after w/o are disabled.

- **Original** keeps the original reference tools.
- **PCE (w/o Push, Verify)** uses the new preview, addressing and retrieval tools. Agents have to discover changes on their own.
- **PCE (w/o Diff, Verify)** sends an alert with a lookup link. Agents must follow it to learn what changed. The final check is off.
- **Full PCE** includes the diff in the request and checks the version again before submission. The figures call this PCE.

<viz-figure data-src="/data/blog/proactive-context-engineering/conditions.json">
</viz-figure>

Two timing ablations use the same version records and retrieval tools as full PCE. PCE (w/o Verify) pushes diffs before inference only. PCE (w/o Push) checks versions at delivery only.

### 4.2 Datasets and task construction

The installation gave me a clear test, but only one package name. To compare the conditions across more tasks, I needed material I could revise repeatedly and score question by question. Concord<sup>[26](#r26)</sup> provides 106 single-sentence edits across 40 hard HotpotQA<sup>[27](#r27)</sup> questions, each with ten Wikipedia passages.

I planned to give the receiving agent a passage containing an error, then correct it after handoff. Before selecting the cases, I gave DeepSeek a closed-book test. With the questions alone, it answered 34 out of 40 correctly. An agent could miss the correction entirely and still get many of the answers right from memory.

I considered using only the questions DeepSeek got wrong. Scoring failed on one of the remaining six. That left five confirmed errors, fewer than the eight cases I needed for development and validation.

I reversed the direction of the edit. I gave the receiving agent the original passage first, then changed one fact to a counterfactual value. An agent might now recognize a correction and still keep its original answer if the new value conflicted with other evidence.

I therefore scored recognition and adoption separately. Suppose I revise a film’s release year from 1985 to 1998 while another passage still gives 1985. An agent may adopt 1998 or explicitly flag the conflict. Both responses pass the update check. Only the first counts toward the adoption rate.

To leave both versions available as evidence, I formatted the material as a Codex session and had the agent in DSH reference it with `@`. After turn one I appended the correction as a user message and kept the old sentence. Turn two asked only the target question. An agent checking the source would see both versions. I selected one edit per changed case and recorded any other passages that still contained the old value.

**Why ask some questions twice?** The receiving agent’s own answer can also preserve the old value. I wanted to see whether agents would be more reluctant to revise an answer they had just given. On the first turn I asked some agents for a table of contents and others for the answer itself. Everyone got the target question on turn two.

**Development, validation and control cases.** I used four core questions during development and held back four validation questions until I froze the plugin at `eval/coherence-frozen`. Each group included one edit unrelated to the answer. Four additional controls covered unrelated edits and unchanged sources.

Each model then ran 15 extended cases and a replay of one real handoff. The extended cases start with a request for page titles. For the handoff I anonymized my DSH–Orca session. The receiving agent first planned the installation and then supplied the commands after the correction.

### 4.3 Models and runtime settings

The main QA experiments used DSH `0.3.0-rc.4` with receiving models accessed through WorkBuddy. DeepSeek V4.1 Flash covered all conditions. MiniMax-M4 and GLM-5.3-Flash covered the core set, the extended set and real handoffs.

For each case, paired conditions used the same receiving model, gateway and client-side decoding settings. Reasoning effort (`reasoningEffort`) was set to `high` throughout. For each model, all conditions used the server’s default temperature setting.

All conditions used an output limit of 32,000 tokens per model call (`maxTokens`). A QA run could involve multiple calls, and reported token usage sums across those calls. Each turn had a 16 KiB reference preview budget and a 420-second timeout. The receiving agent’s only external tool was `reference`, with access restricted to the current run directory.

The two versions used separate worktrees and DSH profiles. The runner shuffled cases and conditions within each batch for each repetition. The base seed `20261220` controlled only the order of execution. Each run logged the plugin commit, model, settings and per-turn usage.

### 4.4 Run counts

The four main conditions cover 12 core cases, three models and three repeats, giving 432 runs. Two additional timing conditions contribute 216 runs, bringing the core total to 648. The extended set compares Original and full PCE once per case and model for 90 runs. The real handoff adds 18 runs.

DeepSeek ran 24 cases in each of three separate compaction conditions. PCE and PCE (w/o compaction engine) compact the conversation after the correction using the custom and default engines respectively. Both then repeat the question. Rewrite gives the receiving agent the revised source from the start.

That gives 828 QA runs. Adding 12 nested-reference runs, six injection and relay runs and 12 reading-state checks brings the main experiment to **858 runs**.

The 828 QA runs on December 22 yielded 827 scorable answers. Three real-case attempts ended without a final event after `create_goal`. I retried each once under the same settings. Two completed. One GLM run with the original plugin still returned no answer. The 30 structural tests used host events.

I ran the messaging comparison separately. It covered 75 single-round runs and 71 completed ten-round runs, of which 69 formed matched sets across all three conditions (Section 5.4). Counts include only the final attempt for each run.

### 4.5 Scoring and statistical tests

If the update already gives B the new name, B can write the correct command without a lookup. Counting tool calls alone would group that answer with one from an agent that never learned of the change. I therefore checked three records for each run.

1. **Delivery.** Did an update event reach the model before its final answer? I also recorded whether the receiving agent called `reference read` in turn two. A diff may already contain everything it needs.
2. **Response.** On changed-answer cases, the **update check pass rate** counts answers that adopt the new value or explicitly flag the correction. The **adoption rate** counts only answers that use the new value. Both rates use all changed-answer runs in that condition as the denominator. Keeping the old value without mentioning the change counts as silent reuse, even if delivery appears in the log.
3. **Task outcome.** For unrelated changes and unchanged sources I checked whether the answer stayed correct. For installation I inspected the package names in the commands. An agent could explain the mistake and still fail to deliver the right command.

The grading script randomized IDs and hid the conditions and pushed content. String matching classified 390 answers as new values, 119 as old values and 318 as ambiguous. Sonnet graded all old and ambiguous answers blind and agreed with all 73 sampled new-value classifications. In an independent second pass, Sonnet agreed on the pass/fail decision for all 117 answers.

Repeated core runs show how consistently a model handles the same question. I reserved statistical testing for the extended set. For each question I paired the two versions and counted how often just one passed, in each direction. I used two-sided exact McNemar tests with Holm correction across the three models.

### 4.6 Cost accounting and agent messaging

**How did I measure input cost?** Concurrent runs can warm the cache for one another. To reduce this effect, I calculated **adjusted input** by adding the first request’s cache reads to the uncached input across the run. This treats each run as starting with a cold cache.

For the core set, I divided total adjusted input by the number of runs to get the mean per run, and by the number of runs that passed to get the mean per task passed. When the answer needed to change, a run passed if the agent adopted the new value or explicitly acknowledged the correction. Otherwise, the agent had to retain the correct answer.

**PCE versus direct messaging between agents.** In multi-agent systems, agents commonly exchange messages to keep one another up to date. In the travel example from Section 3.3, the flight agent A would decide who needs the revised dates and message the hotel agent B and the itinerary planner C. With PCE, the plugin uses the records B and C read to route the change to them directly.

I compared the cost of communicating the same correction in two ways. How many model calls and tokens does it take when agents compose and send messages themselves, compared with a plugin delivering the diff along recorded dependencies?

A root session spawned two subagents, one providing the material and the other taking over the task. Once the receiving agent had read the notes, the root sent the correction only to the source and then sent the question to the receiving agent. I compared PCE with two direct messaging conditions on the same tasks.

- **PCE**. The receiving agent references the source via `reference`. The plugin records the dependency, pushes the diff before the next inference step and checks the version again before delivery.
- **Source notification**. The source knows which agents are participating, decides whom the correction affects and uses `send_message` to notify them.
- **Source notification with read history**. Along with the correction, the root tells the source that the receiving agent has read records 1 through N. The source still sends the update via `send_message`.

The third condition lets me compare the cost of composing a message with that of delivering a diff when the source already knows what the other agent has read.

The single-round experiment included two additional controls. One allowed the receiving agent to ask for updates. The other gave neither agent instructions about notifications. In all conditions, the receiving agent could access only sessions authorized through an `@` mention.

Direct messaging costs tokens both to compose a message and to process it. I therefore counted input and output for both agents, excluding the root session that only coordinated the experiment. Figure 5.7a estimates costs using each model’s listed prices. Figure 5.9 compares usage across rounds in weighted tokens, calculated as uncached input + 0.1 × cache reads + 2 × output.

---

## 5. Results

I report the results in the order of the four properties in Section 3. For a correction to reach a receiving agent, the plugin must first trace the affected records and then deliver the update in time. It can act on the update directly or look up the source. Those choices affect the total cost of coordination.

### 5.1 Editability and provenance

The original fingerprint in Section 3.3 could detect edits to records already read. In the main experiment every correction was appended, leaving those fingerprints intact. The lockfile also recorded the source length, which let the plugin detect the new records. Section 5.2 reports delivery counts.

To test nested references, I had B cite A and C cite B. The provenance row (`BasisRow` in Section 3.3) records which version of A informed B’s answer. This lets the plugin trace a change in A to C even if C has only read B.

When C could read A, it followed the citation and returned the new value in all three runs. What could I tell C if it lacked that permission? Without the provenance row, C never learned of the change. With the row, C received `basis_changed` and reported the change in all three runs. The notification contained none of A’s text.

<viz-figure data-src="/data/blog/proactive-context-engineering/swarm-tests.json">
</viz-figure>

A quotation and a paraphrase behaved differently. With a direct quotation the plugin can use the tag to decide whether C may read it. When B restates A’s words, C receives a new message authored by B. The original tag no longer travels with the claim.

Figure 5.1 includes two more checks. Agents executed no embedded instructions in any of the three trials. When rereading an active session without version pinning, the receiving agent lost the “in progress” marker twice. With pinning it retained the marker in all three runs (Section 3.3).

### 5.2 Freshness and delivery timing

Once the plugin has identified a receiving agent, does the update reach it before it answers? Table 5.1 isolates the six core questions that required the answer to change. Three came from development and three from validation. Three models ran each question three times per condition, giving 54 runs per row. A run can include both delivery and a lookup. Adoption, acknowledgment without adoption and silent reuse are mutually exclusive.

| Condition | Delivered | Read again | Adopted | Flagged only | Silent reuse | Pass rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 0 | 2 | 0 (0%) | 0 | 54 | 0% |
| Tools only | 0 | 2 | 2 (3.7%) | 0 | 52 | 3.7% |
| Notice only | 54 | 51 | 44 (81.5%) | 7 | 3 | 94.4% |
| PCE | 54 | 21 | 44 (81.5%) | 10 | 0 | 100% |

**Table 5.1**  Adopted shows the count and adoption rate. The pass rate is the sum of Adopted and Flagged only divided by 54. Read again counts runs with at least one `reference read` call in turn two.

With new tools alone, only two of 54 runs produced an adoption, both on MiniMax. Telling agents the source had changed raised that count to 44. Including the diff left it at 44. The difference was in the remaining ten answers. With a notice, seven mentioned the correction and three silently kept the old value. With full PCE, all ten mentioned it.

<viz-figure data-src="/data/blog/proactive-context-engineering/decisions.json">
</viz-figure>

The first two groups in Figure 5.2 show why the baseline matters. With the original plugin, none of the three models passed an update check on the changed-answer cases. With the new tools alone, DeepSeek, MiniMax and GLM passed 0, 2 and 0 checks respectively. Full PCE passed all 18 on each model. It used 1.9% to 12.5% more adjusted input than the tools-only condition, which left agents to discover changes on their own.

The last group compares two ways to alert the agent. Consider GLM in the last row. With a notice alone, GLM passed 15 of 18 update checks. With full PCE it passed all 18 while using 4.4% less adjusted input per run. DeepSeek and MiniMax already passed all 18 checks with a notice alone. Full PCE kept those results and reduced adjusted input by 7.5% and 7.9%, respectively.

Delivery carried over to the extended set. Full PCE delivered the correction before the answer in all 42 runs across 14 revised cases and three models.

**What if the change was unrelated?** On the core set, PCE pushed all 36 unrelated corrections. Agents kept the right answer every time. The 18 runs with an unchanged source triggered no pushes.

**Replaying the installation from Section 1.3.** I had corrected the package name in A alone. Two commands tell me whether the early update changed B’s plan. The first should uninstall `dsh-tui`. The second should install the package I subsequently specified, `@deepseek-harness-tui/dsh-tui`.

<viz-figure data-src="/data/blog/proactive-context-engineering/real-chain.json">
</viz-figure>

In the first DeepSeek replay, the receiving agent planned from the first 16 records. After records 17–21 arrived, the plugin sent a 1,050-byte update before the first model request of turn two. It made one `reference read` call and returned `npm uninstall -g dsh-tui` followed by `npm install -g @deepseek-harness-tui/dsh-tui`. The corresponding Original answer recommended `dsh@latest`.

Eight answers from Original failed to name the target package. One more run returned no answer. All nine PCE answers across three models included both commands. I scored the commands as written. The replay did not execute them.

### 5.3 Discoverability and retrieval

In the DeepSeek replay, B looked up the source even after receiving the correction. How often did other agents need that step? Section 3.5 measured coverage at handoff. Here I compared second-turn tool calls when agents received a notice with a retrieval link or the diff itself.

Agents looked up the source in 51 of 54 runs with a notice alone. In the remaining three, GLM skipped the lookup and kept the old answer. With full PCE, the request included the correction and only 21 runs involved a lookup. In 26 of the 44 adoptions, the receiving agent made no `reference read` call in turn two.

**What did agents do with the evidence?** Tool calls tell me where agents looked. I then checked which records they cited in their final answers and whether they adopted the revised value.

**Extended set.** One of the 15 questions involved a change to a system’s name that left the answer unchanged. Both versions answered it correctly. On the remaining 14 questions, none of the three models called `reference` on the second turn with the original plugin, and all retained their old answers. With PCE, DeepSeek, MiniMax and GLM adopted the new value in 9, 9 and 4 cases respectively. Every other answer explicitly mentioned the correction (Figure 5.4).

For the paired test I kept the 11 questions with an unambiguous reversal. Case 08 lost a premise, 28 kept its answer, 38 allowed two interpretations of the date and 39 contained conflicting evidence.

On update checks all three models gave the same result. PCE alone passed 11 pairs and Original alone passed none (adjusted p = 0.0029). Requiring adoption gave 8 versus 0 for DeepSeek and MiniMax (p = 0.023 each) and 3 versus 0 for GLM (p = 0.25). The models acknowledged updates equally often here but differed in how often they adopted them.

<viz-figure data-src="/data/blog/proactive-context-engineering/ext-outcomes.json">
</viz-figure>

**Which corrections led to disagreement?** Repeated core runs let me trace the gap between recognition and adoption to specific questions. With the original plugin, agents retained the old value in all 54 runs that required a different answer. With PCE, agents adopted the new value in 24 of 27 development runs and acknowledged the correction without adopting it in the other three. In the 27 validation runs, they adopted the new value 20 times and only acknowledged it seven times.

<viz-figure data-src="/data/blog/proactive-context-engineering/core-cases.json">
</viz-figure>

**All seven validation answers that flagged a change without adopting it came from one question.** Record 22 revised a film’s release year from 1985 to 1998. Record 17 still said 1985. On its first run GLM cited both records and explained why it kept 1985.

The other film came out in 1996. MiniMax worked out both implications. With 1985 the first film came earlier. With the revised date of 1998 the second came earlier. The answer explained how the correction changed the comparison while leaving the conflicting dates unresolved, so I counted it as recognition only. On the other two changed-answer validation questions, all three models adopted the new value in all 18 runs.

### 5.4 Economy, cache reuse and agent messaging

An agent may need to consult the source to resolve conflicting evidence. It then has to process the retrieved text before it can answer. How much input does an inline diff add, and how much work does it save?

**Update size.** The median diff across 106 Concord edits was 125 bytes (Section 3.6). On the core set, full PCE pushed an average of 379–432 bytes per run, depending on the model.

**How many lookups did sending the diff save?** Of the 54 runs requiring a different answer, 51 involved a lookup with a notice alone, compared with 21 with full PCE (Table 5.1). Across the entire core set, adjusted input for DeepSeek, MiniMax and GLM fell by 7.5%, 7.9% and 4.4% respectively. Total token use, including cache reads and output, fell by about 25%, 24% and 31%.

**How does this compare with the original plugin?** Agents rarely looked back at the source with the original plugin, so they spent little extra input checking corrections. Relative to Original, mean adjusted input with PCE changed by −10.1%, +3.3% and −10.0% for DeepSeek, MiniMax and GLM respectively. Changing the tools alone reduced adjusted input by 20.1%, 7.1% and 11.7% respectively. These figures combine the effects of the preview, reference addresses and tool arguments. In the installation replay, looking up the source and revising the commands took 44–107% more input per run than with the original plugin.

**How much adjusted input did it take to pass a task?** Take DeepSeek’s 36 core runs per condition. With the original plugin, DeepSeek failed all 18 update checks when the answer needed to change. It kept the correct answer in the other 18 runs. Dividing total adjusted input across all 36 runs by the 18 that passed gives about 11,600 tokens per task passed. With full PCE, all 36 runs passed, at about 5,200 tokens per task passed.

Compared with the original plugin, full PCE reduced adjusted input per task passed by about 55% on DeepSeek, 48% on MiniMax and 55% on GLM. Most of the reduction came from passing more tasks in the same 36 runs.

<viz-figure data-src="/data/blog/proactive-context-engineering/cost-accuracy.json">
</viz-figure>

<viz-figure data-src="/data/blog/proactive-context-engineering/token-mix.json">
</viz-figure>

Figure 5.6b separates cache reads, uncached input and output. On all three models, agents read more cached tokens per run with a notice alone than with full PCE.

After a lookup, the next request includes both the conversation prefix and the retrieved text. Repeated prefixes often hit the cache, but they also add to total input. To see how that affects the bill, I priced cache reads, uncached input and output separately for each model.

<viz-figure data-src="/data/blog/proactive-context-engineering/api-cost.json">
</viz-figure>

In the two-turn core experiment at the top of Figure 5.7a, the notice-only arm uses the plugin to alert the receiving agent, who can then look up the change. In the ten-round panels below, the two notification arms rely on the source model to write a message using `send_message`. All three arms in those panels include costs for both agents.

**Why can a higher cache hit rate come with a higher bill?** The hit rate tells us what fraction of input came from the cache. It leaves out the length of the input and the cost of output. For DeepSeek, a million tokens cost \$0.006 for cache reads, \$0.30 for uncached input and \$1.20 for output.

Among the four core conditions in Figure 5.7a, a notice alone produced the highest cache hit rates on DeepSeek, MiniMax and GLM (65%, 65% and 44%). It also cost the most, at \$2.77, \$7.27 and \$1.42 per 1,000 runs respectively, about 12–14% more than full PCE.

The original plugin and the tools-only condition cost less per run than full PCE on DeepSeek and MiniMax. Across all three models, they passed zero and two of the 54 update checks respectively. I also counted runs where the answer should stay the same. Across the four conditions shown, full PCE had the lowest cost per task passed on each model. Per 1,000 tasks passed, full PCE and the original plugin cost \$2.47 and \$4.28 on DeepSeek, \$6.37 and \$11.44 on MiniMax, and \$1.25 and \$2.52 on GLM.

<viz-figure data-src="/data/blog/proactive-context-engineering/cost-pareto.json">
</viz-figure>

**Which methods lie on the cost–performance frontier?** Figure 5.7b plots cost per 1,000 runs on the horizontal axis. By default, the vertical axis shows the update check pass rate. Full PCE passed all 18 checks on each model and cost less than sending a notice alone. With a notice alone, DeepSeek and MiniMax also passed all 18 checks, while GLM passed 15.

Switching to adoption rate adds a point to the MiniMax frontier. With a notice alone, MiniMax adopted the new value in all 18 runs. With full PCE, it adopted the new value in 16 runs and explicitly acknowledged the correction without adopting it in two. Both methods passed 100% of the update checks. Their adoption rates were 100% and 88.9%, respectively.

**The cost of compaction.** Section 3.6 deferred merging versions until compaction. This raises two questions. What does the compaction call cost, and which version survives it? DeepSeek’s compaction calls had a cache hit rate of 14–15%, so I charged them separately using measured usage.

<viz-figure data-src="/data/blog/proactive-context-engineering/compaction-outcomes.json">
</viz-figure>

**Did agents still use the correction after compaction?** I asked DeepSeek the same question again after compaction. Each engine ran 24 times. With both engines, DeepSeek passed all 18 update checks and retained the correct answer in the other six runs. The difference was how often it adopted the new value.

Mean adjusted input per run was nearly identical at 12.1k tokens with the default DSH engine and 12.2k with the PCE engine. Across the 18 runs requiring a changed answer, **switching to the PCE compaction engine raised adoption from 88.9% (16/18) to 100% (18/18)**. With the default engine, two answers flagged conflicting evidence without adopting the correction. With PCE, all 18 corrections carried through to the answer after compaction.

For comparison, Rewrite supplied the revised material from the first turn and skipped compaction. Both runs that silently retained the old value came from the same film question.

**How does PCE compare with direct messaging?** The messaging experiment in Section 4.6 counts work by both the source and the receiving agent. I first compared the cost of one correction, then tracked how the initial handoff and subsequent communication contributed to the total over ten rounds.

Neither additional control passed an update check in its 15 single-round runs. I focus below on PCE and the two conditions in which the source sends messages directly.

**One round.** DeepSeek ran five conditions on 15 extended cases, giving 75 runs. Counting only coordination after the correction, PCE averaged 8,952 weighted tokens. Source notification took 18,086, rising to 19,554 when I told the source who had read what. PCE cost less on 11/15 and 14/15 pairs respectively (two-sided sign tests, p = 0.12 and 0.001).

In that order, the three conditions passed 12, 10 and 12 checks, with 7, 8 and 9 adoptions. In this session tree the plugin delivered the source’s acknowledgment of the edit. Several agents still wanted more direct evidence.

Those figures start at the correction. Including the initial handoff put PCE above both messaging methods. PCE averaged 43,433 weighted tokens for the whole run, against 39,979 and 41,369.

To locate the extra cost, I isolated the receiving agent’s first turn. With PCE, it used about 24.3k weighted tokens on average, compared with about 12.0k in each messaging group. I had yet to append a correction to the source.

I went through all 65 tool calls during handoff and found 26 errors. One type of error involved session identifiers. The agent already had a native session ID, so it put that ID straight into `ref`. My tool only recognized the plugin’s own identifiers.

I added support for native session IDs under the same authorization checks, accepted `parent#child` and marked the current session in listings. I then compared the eight cases shared by the two batches. The extra cost of the initial handoff for the receiving agent in the PCE group, relative to source notification, fell from 13.0k to 4.5k weighted tokens on average.

**What if the same task keeps changing?** PCE paid the extra handoff cost once and could save a message on each subsequent edit. To measure cumulative usage, I kept each session tree alive for ten rounds. On odd rounds I alternated the answer-bearing sentence between its new and old values. On even rounds I changed an unrelated sentence on another page using a Concord distractor. The receiving agent answered the same question after each edit.

For each model, I compared the three methods on the same cases. DeepSeek and GLM each had eight matched cases. One MiniMax handoff timed out on case 40, so I used the other seven cases for all three MiniMax conditions. Across these 69 runs and 690 answers, I compared cumulative costs and model calls from the initial handoff through the end of round ten.

<viz-figure data-src="/data/blog/proactive-context-engineering/rounds-cumulative.json">
</viz-figure>

**How many rounds does it take to recover the extra cost of handoff?** The lower panels of Figure 5.7a compare ten-round totals. Select a model to see cumulative costs at handoff and after rounds 1, 2 and 10. Consider the eight DeepSeek cases. At DeepSeek list prices, handoff cost \$7.97 per 1,000 runs with PCE, \$6.08 with source notification and \$5.46 when the source knew who had read what. By the end of round 2, mean cumulative cost for PCE fell below both alternatives for the first time. By round 10, PCE cost \$17.57, 12% less than source notification (\$19.96) and 27% less than notification with read history (\$24.01).

Figure 5.9 counts weighted tokens for the same runs, starting at handoff. Fixed token weights put the crossover at a different point from model-specific prices. On DeepSeek, mean cumulative use was already lower for PCE by the end of round one. After ten rounds PCE averaged 38% less than notification with read history, and cost less on all eight cases (p = 0.008). Against ordinary source notification the average difference was 20%, with lower cost on five of eight cases (p = 0.73). The first comparison was more consistent across cases.

Where did the extra calls come from? In the 40 DeepSeek rounds with unrelated changes, sources that knew who had read what sent 40 messages. Sources deciding for themselves sent 15. The plugin also passed on unrelated edits, but appending an event saved the model call to compose a message.

**How many times did the model read the same prefix?** As I mentioned in Section 1.1, Manus puts a high priority on the cache hit rate.<sup>[3](#r3)</sup> In Section 3.6, I rearranged the request to preserve the shared prefix across successive calls. After ten rounds, I counted how many calls each method made.

On DeepSeek, the cache hit rates were close. PCE hit 94% and the messaging groups hit 95% and 96%. Each call read about 16–17k cached tokens. From handoff through round ten, PCE averaged about 27 model calls, source notification 38 and notification with read history 52.

<viz-figure data-src="/data/blog/proactive-context-engineering/rounds-cache.json">
</viz-figure>

**How much do fewer calls save on other models?** On MiniMax, source notification averaged 75.9 calls, notification with read history 72.1, and PCE 35.6. The corresponding costs per 1,000 ten-round runs were \$210.67, \$186.93 and \$88.18. On GLM the three methods averaged 64.0, 64.2 and 26.4 calls, costing \$44.84, \$47.64 and \$19.06 respectively.

On MiniMax, PCE cost less in six of seven matched cases against each notification method. On GLM the corresponding counts were seven of eight and eight of eight.

---

## 6. Conclusion

When I started building the plugin, I just wanted one agent to be able to read another agent’s conversation. Then I began to wonder what happens when the source changes after that first read. PCE is my first attempt at answering that question. PCE establishes a dependency when an agent first reads a source. A context lockfile records the source version and the range of messages the agent has read. Whether the source agent revises a conclusion after further investigation or the user changes the requirements, the system can follow these references to identify the relevant agents. The plugin schedules delivery according to the kind of update and checks the referenced versions again before submission. The source agent can thus share an update without maintaining a list of readers or composing individual notifications.

Ablations across three models show that proactive propagation improved the update check pass rate. On core cases requiring a change in the answer, the pass rate rose from 3.7% (2/54) with improvements to the reference and retrieval interfaces alone to 100% (54/54) with full PCE. PCE delivered all 54 corrections before the agents answered. The agents adopted the new value in 44 answers and explicitly acknowledged the correction in the remaining ten. In all nine replays of the installation task, the models generated uninstall and install commands consistent with the user’s revised instructions. On counterfactual questions, agents could recognize a correction yet retain their original judgment on the strength of other evidence. The evaluation therefore distinguishes delivery, recognition and adoption and assesses each final output against the task requirements.

PCE reduced the work required both to retrieve source material and to compose notifications. Across the 54 core runs that required a different answer, full PCE and a simple update notice yielded the same adoption rate of 81.5%. With full PCE, the number of runs involving a lookup fell from 51 to 21, and the number that silently reused the old value fell from three to zero. Including the initial handoff, PCE cost less on average than either source notification strategy in matched ten-round experiments on all three models. Compared with letting the source decide whom to notify, PCE reduced mean cost by 12% on DeepSeek, 58% on MiniMax and 57% on GLM.

Future work could examine how update timing and conflicting evidence affect context consistency. Varying the arrival time of corrections, the number of concurrent readers and the depth of reference chains would help isolate the effects of propagation before inference and verification before delivery on stale references, delivery latency and coordination cost. When sources disagree, their authority, version histories and task constraints could inform when an agent should adopt a correction, consult the original evidence or seek clarification. Potential applications include tracking file versions during parallel edits to a shared codebase, preserving evidence provenance across a message bus, and checking dependencies before a scheduler executes the next step of a long-running task.

---

## One more thing. Everything is a plugin

An earlier refactor of the `@` plugin made it possible to use the same approach across Claude Code, Codex and DSH.

In November 2026 I read a Xiaohongshu post by momo about DSH community plugins.<sup>[28](#r28)</sup> Momo had noticed that many developers tried to pack every related feature into a single plugin. Users who wanted just one feature had to install the whole bundle. Momo suggested applying DSH’s “everything is a plugin” principle to the bundle itself. Put the shared code in a base plugin and ship individual features as small plugins that users can install independently.

That made me look at how I had implemented the different sources behind `@`. Switching off local agents made them disappear from the menu, yet the model could still read them. I found `local-agent` spread across five files. Anyone adding a source had to change the core itself.

I split the sources out one at a time. The core now handles registration, permissions, model tools and the menu shell. Each source declares its own settings and supported operations. Turning a source off disables listing, searching and reading together. Third parties can use the public interface, and the package includes a guide an agent can follow to write a source plugin. Users still install a single npm package.

<viz-figure data-src="/data/blog/proactive-context-engineering/diagram-plugin-split.json">
</viz-figure>

That split paid off when I built the context lockfile. I needed to know which source a receiving agent consulted, which version it saw and what changed. Each source plugin already knew how to read its own format, whether Claude Code or Codex. DSH’s public `pre-step`, `turn-stopping` and compaction interfaces gave me the remaining hooks. I implemented delivery, verification and compaction without changing the host.

Users can extend the same interface. Suppose you want to `@` your project notes. In settings, choose “Nothing to @ yet? Create it” and enter Create mode. “Try now” fills in `/reference-source-author`. Tell the agent where the notes live, how to search them and what a selection should return. The agent can implement a source plugin against the same interface as the bundled sources.

This is the AI-native workflow I wanted to try. A user describes a new way to reference material in conversation. The agent turns it into an inspectable plugin that the user can enable or disable. Once enabled, the source is available from the same `@` menu.

If you want to try `@` references, you can search for `dsh-reference-anything` under "Plugins → Add plugin" in the DSH desktop app, or install it from [DSH Market](https://dshmarket.com/zh/p/Chael-Chael/dsh-reference-anything/). The source code is on [GitHub](https://github.com/Chael-Chael/dsh-reference-anything). Issues are welcome, and so are your own sources.

---

## Acknowledgements

Thanks to the authors of Concord for making their code and data public. The synthetic test cases in this article were all adapted from it. Thanks to momo for the post about the DSH plugin ecosystem, which directly prompted the plugin refactor at the end of this article. Thanks to the DeepSeek Harness team for the plugin interfaces they left open. All the mechanisms in this article are built on those interfaces.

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
8. <span id="r8"></span>DeepSeek. [DeepSeek Harness.](https://github.com/deepseek-ai/deepseek-harness) GitHub. Checked against 0.3.0-rc.4.
9. <span id="r9"></span>Chenyu Zhu. [dsh-reference-anything.](https://github.com/Chael-Chael/dsh-reference-anything) GitHub, 2026.
10. <span id="r10"></span>Konstantin Dunas. [On the Nature of the Swarm.](https://www.primeintellect.ai/blog/on-the-nature-of-the-swarm) Prime Intellect Blog, 2026-10-06.
11. <span id="r11"></span>Chupei Wang, Jiaqiu Vince Sun. [Unable to Forget: Proactive Interference Reveals Working Memory Limits in LLMs Beyond Context Length.](https://arxiv.org/abs/2506.08184) ICML 2025 Workshop on Long Context Foundation Models.
12. <span id="r12"></span>Sourav Chattaraj, Kanak Raj. [LLMs Remember First, Forget Last: Dual-Process Interference in Large Language Models.](https://arxiv.org/abs/2603.00270) arXiv:2603.00270, 2026.
13. <span id="r13"></span>Lance Martin. [The components of agent memory.](https://www.anthropic.com/engineering/components-of-agent-memory) Anthropic Engineering, 2026-11-06.
14. <span id="r14"></span>Di Wu et al. [LongMemEval: Benchmarking Chat Assistants on Long-Term Interactive Memory.](https://arxiv.org/abs/2410.10813) ICLR 2025.
15. <span id="r15"></span>Yuanzhe Hu, Yu Wang, Julian McAuley. [Evaluating Memory in LLM Agents via Incremental Multi-Turn Interactions.](https://arxiv.org/abs/2507.05257) arXiv:2507.05257, 2025.
16. <span id="r16"></span>Amp. [Handoff (No More Compaction).](https://ampcode.com/news/handoff) Amp News, 2025-10-23.
17. <span id="r17"></span>Amp. [Amp, Rebuilt.](https://ampcode.com/news/neo) Amp News, 2026-05-06.
18. <span id="r18"></span>Anthropic. [Claude Code v2.1.333 release notes.](https://github.com/anthropics/claude-code/releases/tag/v2.1.333) GitHub, 2026-11-30.
19. <span id="r19"></span>Junde Wu et al. [Git Context Controller: Manage the Context of LLM-based Agents like Git.](https://arxiv.org/abs/2508.00031) arXiv:2508.00031, 2025.
20. <span id="r20"></span>Rulin Shao et al. [Context Language Models.](https://arxiv.org/abs/2609.37725) arXiv:2609.37725, 2026.
21. <span id="r21"></span>Ephemeral AI Lab. [LayerFS.](https://github.com/Ephemeral-AI-Lab/layerfs) GitHub.
22. <span id="r22"></span>Jujutsu contributors. [Jujutsu: a Git-compatible version control system.](https://github.com/jj-vcs/jj) GitHub.
23. <span id="r23"></span>Iterative. [DVC: Data Version Control.](https://dvc.org/) dvc.org.
24. <span id="r24"></span>NixOS. [Nix flakes and flake.lock.](https://nixos.wiki/wiki/Flakes) NixOS Wiki.
25. <span id="r25"></span>Salsa contributors. [Salsa: a framework for on-demand, incremental computation.](https://github.com/salsa-rs/salsa) GitHub.
26. <span id="r26"></span>Yingying Liu, Junzhou Fang, Chenxiong Qian. [When Agent Context Goes Stale: Incoherence in Volatile Agent Context.](https://arxiv.org/abs/2610.05281) SOSP 2026 AgenticOS Workshop, 2026-10-04. Code and data: [github.com/FFFFFFFANG1/Concord](https://github.com/FFFFFFFANG1/Concord).
27. <span id="r27"></span>Zhilin Yang et al. [HotpotQA: A Dataset for Diverse, Explainable Multi-hop Question Answering.](https://arxiv.org/abs/1809.09600) EMNLP 2018.
28. <span id="r28"></span>momo. A Xiaohongshu post on DSH community plugins and “everything is a plugin”, 2026-11.
