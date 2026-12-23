## TL;DR

跨 Agent 交接后，来源会话仍可能更新。接手的 Agent 即使能访问原文，也很难仅凭已有快照判断何时需要回查。我把这个问题称为**交接后的上下文更新**。

本文提出 **Proactive Context Engineering（主动式上下文工程）**。我在 `dsh-reference-anything` 中实现了上下文锁文件，记录每个读者见过的版本和范围。来源更新后，插件向相关读者追加差异，读者据此决定是否回查、采纳或报告冲突。

我在三个模型上分别测量更新的送达、察觉和采纳。扩展集有 14 道题的答案发生变化。原版在 42 次运行中均沿用旧值。开启 Diff+Verify 后，42 次回答均采纳了新值或明确指出更正，其中 22 次采纳。重放一次真实的安装任务时，三个模型共 9 次均给出了正确的卸载和安装命令。

---

## 1. Introduction

### 1.1 Context Engineering 的兴起

2025 年，Andrej Karpathy 用 context engineering 描述一项精细的工作，给模型的下一步准备恰好够用的信息<sup>[1](#r1)</sup>。Anthropic 把目标说得更具体，找到一组尽量少、信号尽量强的 token。内容越积越多，模型对关键信息的利用反而可能变差，这就是 context rot<sup>[2](#r2)</sup>。

Manus 通过在末尾追加内容来复用 KV cache，并把长材料存入文件系统<sup>[3](#r3)</sup>。Anthropic 建议在上下文中保留路径和链接，按需加载原文<sup>[2](#r2)</sup>。Cursor 在生成摘要时将聊天历史写入文件，长工具输出也可按需读回<sup>[4](#r4)</sup>。

这些做法可以概括为**结构化摘要与原文指针**（图 1.1）。这种设计有一个隐含假设，即模型能够判断何时需要沿指针回查原文。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-context-form.json">
</viz-figure>

### 1.2 多 Agent 协作与上下文交接

在 T3 Code、Orca、Paseo 和 herdr 等 Agent 开发环境（ADE）中，用户可以同时运行多个 Agent，把一个会话中的任务交给另一个会话。交接也会跨越运行 Agent 的程序（harness），例如先在 Claude Code 讨论方案，再由 Codex 实现。在 Agent 集群（swarm）中，同一任务还会被拆给多个并行工作的 Agent<sup>[5](#r5),[6](#r6)</sup>。

Cognition 的 Walden Yan 将决策分散和上下文共享不足视为多 Agent 系统脆弱的主要原因，并据此主张采用单线程 Agent<sup>[7](#r7)</sup>。这一观察也指出了多 Agent 协作对上下文管理的要求。

当来源与接手方并行工作时，一次交接只能传递当时的状态。本文研究的问题是，**交接完成后，如何让依赖旧版本的 Agent 在下一次决策前获知相关变化？**

### 1.3 研究来由：我写的 dsh-reference-anything 插件

我为 DeepSeek Harness（DSH）<sup>[8](#r8)</sup> 写了一个插件 `dsh-reference-anything`<sup>[9](#r9)</sup>。在输入框里键入 `@`，可以选中 Claude Code、Codex、网页 AI 的会话或网盘文件。模型先拿到预览，随后能用 `reference` 工具翻阅原文。

我在把 DSH 接入 Orca 时装错了一个包。后来我把这段会话截在更正之前，让另一个 Agent 接手安装，再把含有正确包名的记录追加回原会话。第 5.6 节重放了这次交接。类似的依赖关系也出现在 ADE 的跨工具交接（第 2.2 节）和 DSH 同一进程内的子 Agent 协作中。

### 1.4 横向扩展下的上下文问题

Prime Intellect 将上下文扩展分为两个方向。压缩延长单个 Agent 能覆盖的时间范围，并行运行多个 Agent 则增加系统可用的上下文窗口总量<sup>[10](#r10)</sup>。横向扩展改变了推理算力的分配方式，代价在于跨窗口传递状态会消耗 token，也可能损失信息。

图 1.2 沿用他们的两个分类维度，即原始状态是否保留，以及摘要能否针对后来提出的问题生成。单纯压缩既不保留完整状态，也预先固定了摘要。把原文写入磁盘可以保留状态。一次性子 Agent 可针对问题作答，常驻子 Agent 则同时支持状态保留和后续追问。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-swarm-dimensions.json">
</viz-figure>

在横向扩展里，会出现三个单 Agent 时不明显的问题（图 1.3）。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-three-problems.json">
</viz-figure>

**第一，察觉信息缺口。** 接手方需要先判断哪些材料可能相关，才能定位并读取它们。我把这种对读者判断能力的额外要求称为 **awareness tax（察觉税）**。

**第二，交接后的版本分歧。** Prime Intellect 将文件过期视为一般的存储问题。在并行协作中，常驻的来源 Agent 可以继续工作，用户也可以回到原会话修订要求。即使读者在交接时取回了完整状态，它持有的副本仍可能在下一步决策前过期。

**第三，旧信息对新判断的干扰。** 读者收到更正时，上下文里可能同时保留旧值及其复述。这与认知科学中的前摄干扰（proactive interference）相似。已有研究发现，同一事实被反复更新后，模型取回最新值的准确率会下降，修改提示词的改善有限<sup>[11](#r11)</sup>。另有研究观察到 Transformer 对靠前信息的保留优势<sup>[12](#r12)</sup>。

### 1.5 Proactive Context Engineering 的定义

本文将 **Proactive Context Engineering** 定义为一种面向动态来源的上下文管理方法。系统记录读者已经接触的内容及版本，检测来源变化，并在读者再次请求原文之前主动提供相关更新。

图 1.4 将更新过程分为两个阶段。系统先定位并送达变化，读者再结合任务判断是否回查、采纳或指出冲突。Proactive Agent<sup>[13](#r13)</sup> 研究 Agent 何时主动帮助用户。本文研究系统何时主动向 Agent 提供信息，并分别度量送达和使用。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-pce-concept.json">
</viz-figure>

### 1.6 我为什么从回读转向更新

最初的动机是“模型不回去读”。我翻了 2026 年 10 到 11 月的 84 个插件测试会话，最典型的失败是：插件只给模型看了一段对话的结尾，问题却需要更早的内容，模型没有回去读原文，而是用二手信息填上了空白。比如插件只展示了 10 条消息中的第 7 到 10 条，模型就依据第 8 条开头的一段转述，把用户问过的 5 个问题列成了 3 个；另一次它悄悄把“第 3 条消息”理解成“第 3 个用户问题”，用看得见的部分作答，末尾还问“需要我另外读取那条记录来确认吗”。在 10 个需要更早内容的提问里，模型只回去读了 6 次。

12 月 19 日，我选取三个历史案例，在当前版本上各重跑三次。九次运行中，读者都回查了原文并正确作答。这些案例有一个共同特征，预览范围本身就能提示读者哪些记录缺失。相比之下，交接之后追加的更正不会改变读者手中快照的完整性。

据此，我在实验中保留了回查工具，在两轮对话之间向来源追加更正，第二轮只询问任务本身。这个设置将读取能力与主动回查的触发条件分开。

### 1.7 设计目标

基于上述观察，我提出主动式上下文工程的四个设计目标。

- **Fresh（及时性）** 在下一次相关决策前，将变化送达受影响的读者。
- **Discoverable（可发现性）** 让读者识别信息缺口，并能依据提示定位和取回原文。
- **Editable（可编辑性）** 为引用内容提供稳定地址，用版本和差异表示修订，保留读取与推送记录。
- **Economical（经济性）** 在满足任务要求的前提下，控制上下文占用、前缀重读和额外模型调用。

这四个目标之间存在权衡。提前推送可以缩短更新延迟，却会增加输入。直接改写旧记录可以消除部分冗余，却会缩短可复用的缓存前缀。第 3 节从可编辑性出发，依次讨论送达时机、证据回查与成本控制。

---

## 2. Related Work

### 2.1 上下文工程、交接与版本化上下文

**按需读取与长期记忆。** 从检索增强生成到长上下文、压缩与跨会话记忆，上下文工程始终需要决定哪些信息应当保留，哪些可以留待后续读取。Anthropic 指出，后续 Agent 可能信任错误笔记，因而需要定期核对原始记录<sup>[14](#r14)</sup>。LongMemEval 和 MemoryAgentBench 也分别评测知识更新与冲突解决能力<sup>[15](#r15),[16](#r16)</sup>。

在工程实践中，选择材料的时机逐渐后移。Anthropic 让子 Agent 回传引用<sup>[5](#r5)</sup>。Amp 一度用 Handoff 取代压缩<sup>[17](#r17)</sup>，随后恢复压缩，并支持新会话按需引用旧会话<sup>[18](#r18)</sup>。Claude Code 2.1.333 在压缩后也不再自动附回可重新读取的文件、下载内容和工具结果<sup>[19](#r19)</sup>。这些设计把一部分信息选择权交给读者，因而需要考察读者实际发起回查的条件。

**交接中的信息保留。** When “Must” Becomes “Maybe” 将停止条件写入固定字段后，下游执行被禁止动作的比例从 85.2% 降至 0%<sup>[20](#r20)</sup>。HSC-Bench 比较了最近几轮对话和结构化状态描述，两种交接方式保留关键证据的比例分别为 12.6% 和 93.0%<sup>[21](#r21)</sup>。这两项研究考察交接材料本身能保留多少约束和证据。本文进一步允许读者访问原文，并在交接完成后修改来源。

**版本化上下文。** Git Context Controller 用提交、分支和合并管理单个 Agent 的记忆<sup>[22](#r22)</sup>。Context Language Models 允许模型改写上下文文件，并通过后缀缓存复用控制成本<sup>[23](#r23)</sup>。本文跟踪另一个仍在运行的 Agent 的版本，在托管 API 上通过追加差异保留前缀。LayerFS 为各 Agent 提供私有覆盖层，以 whiteout 标记删除，在提交时合并更改并退回冲突<sup>[24](#r24)</sup>。第 3.4 和 3.6 节分别借鉴其提交时核对与分层表示。

**依赖追踪。** jj 在上游修改后自动变基后代<sup>[25](#r25)</sup>。读者已经形成的推理难以按行合并，因此我只向下游传播变更信息。DVC 和 Nix 用锁文件记录依赖的确切版本<sup>[26](#r26),[27](#r27)</sup>，这启发了上下文锁文件的设计。Salsa 在下游结果未变时终止传播（early cutoff）<sup>[28](#r28)</sup>，为限制多级引用中的连锁通知提供了依据。

最接近本文的工作是 Concord<sup>[29](#r29)</sup>。它记录 Agent 读取的内容及版本，在内容过期时刷新、标注或强制重读。本文将这一问题放在跨会话交接中，利用各读者的读集合筛选更新，并比较仅通知、直接追加差异和提交前核对三种机制。

### 2.2 现有 ADE 的交接机制

2026 年 12 月，我读了 Paseo、herdr、T3 Code、Orca 四个 ADE 的源码，看它们交接时到底送了什么。Paseo 送最近 80 行时间线，不提供回读工具，只写一句“更早的历史已省略”。herdr 不传对话，直接去读对方的终端，读不全时让对方把内容写成文件、只回传路径。T3 Code 做得最细：按优先级挑内容，说明哪些被省略了并附上编号，提供专门的回读工具，还支持“只补上次之后的新内容”。Orca 有两种模式，一种给最新状态加记录文件的路径，另一种要求接手方先把完整记录读一遍。

这四种实现主要记录交接了哪些材料。读者是否实际回查、是否在后续决策中使用这些材料，需要从工具调用和回答中另行判断。例如，T3 Code 的文档建议用户在下一条消息中重复关键约束。这也说明了区分材料送达与约束执行的必要性。

### 2.3 引用工具接口的演进

这一节回顾 `@` 引用背后的上下文结构：模型在用户 `@` 的那一刻看到什么，之后又通过哪些工具把更多内容取回来。图 2.1 把每个阶段读者的上下文画成一条从左到右的带子，宽度示意各部分的大小。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-reference-evolution.json">
</viz-figure>

**整段注入，然后改成预览加出口（2026-08-16）。** 第一版在 pre-step（每轮请求发出之前、插件可以往上下文里追加内容的时机）把整段对话作为一块不可信的背景材料放进去，超出预算就从前往后删。问题出在模型看得到什么：内容块里没有 uri，截断以后模型没有任何凭据去要剩下的部分；被删掉的轮次也没留下痕迹，模型看到的是节选，却不知道这是节选。当天就改成只注入最近 10 轮，同时写明 uri、总轮数和展示的是哪几轮，并给读取工具加上往前翻页的参数：

```ts
reference_read({ uri, limit, before })   // 轮次从最早一轮开始编号，对话变长后旧编号仍然有效
```

**来源变多，工具变多（2026-08 至 10）。** 接入网页 AI、网盘和本地 Agent 之后，附件、搜索、看图各有一个工具，本地 Agent 还有自己的一套定位参数，工具涨到七个，工具说明里不得不写“本地引用不接受 uri、cursor、before 和 detail”。10 月底统一了分页契约，正文只出现一次，`next` 是现成的位置，原样复制回去就行；预算改成一次发送里所有 `@` 共享 16 KiB：

```text
ref → revision + items + next
```

**合并成一个工具（2026-11-14）。** 每接入一个来源，工具和描述就多一份，提示词随来源数量膨胀；版本号又是必填参数，被引用的会话每多一条消息，模型手里的版本号就过期了。于是七个工具合并成一个，`source` 只取插件类别，`id` 长期稳定，版本号藏进 `next`：

```ts
reference({ source, id?, op: 'list' | 'search' | 'read', args? })
```

代价在 12 月的重跑里出现了：参数变成“顶层字段加一个嵌套的 `args`”，模型翻页时常把 `id`、`op`、`next` 全塞进 `args`。本文把地址统一成一个 `ref`，`next` 改成一条可以原样照抄的完整调用，并把引用块挪到用户问题之前、在末尾追加更正事件：

```ts
reference({ op: 'list' | 'search' | 'read' | 'diff' | 'check', ref?, query?, role?, from?, to?, next? })
```

这些接口都在 `@` 时提供快照，后续读取由模型发起。统一接口降低了取回原文的成本，交接后的版本变化仍需要独立的触发机制。

---

## 3. Method

以下用一次预算修订说明方法。用户在 Claude Code 中与 Agent A 确定预算上限为 5 万，Agent B 在 DSH 中通过 `@` 引用该会话并制定执行计划。随后用户回到 A，将上限调整为 8 万。系统需要定位 B 所依据的版本，判断这次修订是否影响 B，并选择合适的送达时机。

### 3.1 问题定义

我把被引用的会话叫作**来源** A，把接手工作的 Agent 叫作**读者** B。B 在预览和后续工具结果中看过的 A 的记录，构成它的**读集合**。同一个来源可以有多个读者，每个读者看到的版本和范围都可能不同。

本文考虑两类变化。一类是读者看过的记录被改写，另一类是来源追加了用户的更正或否决。预算调整属于后一类，原记录的内容和位置都可以保持不变。

实现受三个条件约束。模型已经使用旧内容生成了后续记录，替换原文无法撤回这些推理。前缀缓存依赖相同的字节序列，修改越靠前，可复用的前缀越短。DSH 向插件提供只读请求，常规推理步骤中的更新只能追加。

我把问题拆成三步。先从日志检查更正是否在作答前送达，再从答案区分采纳、指出冲突和静默沿用旧值，最后核对为此付出的 token。这样，一次有依据的质疑就能和完全没看到更新的回答区分开。

### 3.2 为什么需要一个中间层

先考虑由 Agent 直接互发消息的方案。图 3.1 中，甲、乙、丙分别负责东京旅行的机票、酒店和行程。乙和丙读取甲的会话后，用户把日期从 5 月 1–5 日改为 5 月 3–7 日。甲更新了机票，乙仍按原日期预订酒店。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-tokyo.json">
</viz-figure>

这里的关键在于**读取是静默的**。B 通过插件读取 A，A 的会话不会自动记录 B 读过哪些内容。直接通知因此需要额外的依赖信息。

- **谁需要收到通知？** A 知道哪句话变了，B 知道自己读过什么。锁文件把这两条信息连起来。
- **什么时候回查？** B 可以每轮去读，也可以等到收到变更信号再读。这两个策略的开销取决于更新频率。
- **要不要广播？** 如果每个 Agent 都向所有其他 Agent 广播一次，n 个 Agent 就要发送 n(n−1) 条消息。读者名单让通知可以定向发送。
- **哪些步骤可以交给代码？** 比较版本、找到读者、组装更新、安排送达都能在插件里完成。理解这次变化如何影响任务留给模型。

这套分工也适用于没有共同消息通道的场景。例如，A 是已经结束的 Claude Code 会话，B 在 DSH 里继续工作。只要读者仍有权访问来源，插件就可以在检查点比较版本。

Cognition 强调在 Agent 之间共享完整轨迹，并指出行动中隐含的决定可能相互冲突<sup>[7](#r7)</sup>。我沿着这个思路追问了一步。即使 B 在交接时读到了完整轨迹，下一刻 A 又写了一条新决定，谁负责让 B 知道？

这个问题在计算机体系结构中早有先例（图 3.2）。多核 CPU 的每个核心都有私有缓存，某个核心改写了内存，其他核心手中的副本就过期了；结论是一致性必须由系统层统一维护，不能指望每个程序自己互相通知。两者有一处关键差别，恰好是本文的技术难点：CPU 缓存中的旧数据可以真正作废，模型上下文中的旧 token 却删不掉，只能在后面追加更正，等到压缩时再真正改写。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-coherence-map.json">
</viz-figure>

我把已经写进记录的变化交给插件同步。至于为什么改、接下来怎么分工，Agent 仍可以互相发消息。第 5 节分别测量更正是否送达、读者如何作答，以及两种协作方式各自的开销。

### 3.3 可编辑性：上下文锁文件

可编辑性要求一次修订能追溯到具体来源、版本和记录（图 3.3）。插件为来源分配稳定地址，为每个读者分别维护上下文锁文件。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-editable.json">
</viz-figure>

**地址与版本。** 每条消息按内容算一个指纹，时间戳、随机编号不参与计算；内容改动一个字，指纹就变。会话日志只往后追加，所以“前 n 条”本身就是一个完整的历史版本，记作 `cid@n`，另附一个由前 n 条指纹串联算出的前缀哈希，用来发现中间被改写。比较两个版本时先比条数，再比逐条指纹。要让引用在多个会话之间传递，同一个对象在任何会话里都要有同一个名字：插件取来源类别加对象自带身份（如 Codex 的会话 id）的 SHA-256，用 Crockford base32 截取前 8 位，例如 `k7f3q9xm`。它是确定性的，不需要登记表，文件改名后也不变。记录写作 `k7f3q9xm#14`，版本写作 `k7f3q9xm@15`。模型只看到这些短编号，指纹只放在元数据里。

**账本即锁文件。** 插件为每个读者维护一本借阅记录：读了哪个来源、当时的版本、读到哪几条、是预览还是自己翻到的。原始依据都在 B 自己的会话日志里，`@` 注入的消息和每次 `reference` 的结果都带着版本和编号，所以账本随时可以从日志重新算出，DSH 重放会话时也能精确还原。多个 Agent 互相引用时，只记“B 读了 A”还不够：C 读了 B，B 的上下文里却嵌着 A 的旧内容。所以插件注入的每一块内容都带出处标签，B 写出的每条记录再带一条出处行，注明它依据了哪个对象的哪一版。

**追加更正的检测。** 最初我只对读者引用的记录计算联合指纹。在真实宿主中追加更正后，作为依据的第 3 条记录保持不变。为覆盖这种情况，我在锁文件中同时记录读者看过的范围和当时的来源版本。`pin` 表示读取时的版本，`told` 表示上次通知到的版本。

```ts
interface SourceLock { cid: string; pin: number; told: number }   // 读者钉住的版本、上次告诉读者的版本
interface BasisRow  { n: number; basis: { cid: string; at: number }[] }   // B#3 ← A@21

// C 每一步开始前，沿依赖闭包往上查（最深 3 层，带环保护）
for (const row of basisRowsReadBy(C))
  for (const b of row.basis)
    if (versionOf(b.cid) > b.at) classify(b.cid, b.at, versionOf(b.cid))   // 同 3.4 节的相关性规则
```

`reference check` 对应 `git status`，给出读者版本与当前版本。`reference diff` 对应 `git diff`，列出逐条变化。下面用原地编辑举例。第 14 条预算记录在版本 14 和 15 之间被修改，插件用一行 JSON 标出版本和位置，再用 unified diff 给出新旧内容。

```text
<reference-event>
{"type":"update","ref":"k7f3q9xm","from":14,"to":15,"complete":true,"read_changed":[14]}
diff --reference k7f3q9xm@14 k7f3q9xm@15
@@ #14 user @@
-预算上限：5 万
+预算上限：8 万
</reference-event>
```

JSON 头只记录版本与变化位置。工具说明统一解释差异标记，减号行表示该版本中已被替换的内容。模型熟悉 unified diff 的格式，读者可以同时看到旧值、新值及其地址，插件也能将变化与锁文件对齐。这延续了 Manus 保留错误轨迹的思路<sup>[3](#r3)</sup>。直接替换原文会缩短缓存前缀，也无法同步消除读者在后续记录中对旧值的复述。

**钉住版本读取。** 开启 `pinnedReads` 时，读者可以先按开始翻页时的版本读完追加式日志，再查看后续变化。对还在生成的内容，读者需要知道它是否已定稿，所以我把进行中状态也放进读取结果，在 5.5 节单独测试。

### 3.4 及时性：检测、判断、送达

及时性取决于三个环节，即变更检测、相关性判断和送达时机（图 3.4）。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-timely.json">
</viz-figure>

**检测。** 来源若是同一个 DSH 进程里的会话，它每增加一条消息，DSH 都会发出 `session/event`，插件立刻得知；不在同一进程的会话没有这种廉价信号，退回重新加载比较。来源若是 Claude Code 或 Codex 的会话文件，插件在 B 每一步开始前看文件的修改时间和大小，没变就什么都不做，变了才在后台重新解析。

我把相关性判断分成三层。不同语言的更正措辞各异，来源本身也不可信，所以前两层只用结构化信号。

1. **来源与范围。** 用 Claude Code 的 `isMeta`、DSH 的 `source.kind` 等字段判断消息身份。把规范化空白后的指纹与读者当时所见的版本比较，再检查读集合中的记录和字符范围。
2. **读者声明的依据。** 工具说明要求读者引用 `[k7f3q9xm#7]` 这样的地址。插件只解析约定格式。没有声明时，按读过的范围核对。
3. **语义。** 读者结合当前任务判断，更正是否改变了要交付的内容。

Concord<sup>[29](#r29)</sup> 的短材料正好说明了为什么需要第二层。如果十段材料全部进入上下文，47 处无关改动和 48 处答案改动都落在读集合里。读者具体引用了哪一句，能进一步缩小核对范围。

**送达时机借鉴 LayerFS 的提交。** LayerFS 的 Agent 在钉住的快照上工作，期间不收任何通知，只在提交时检查。对 B 而言，交答案相当于提交，所以本文以交答案前的核对（Verify）为主要时机：插件在 `agent/turn-stopping` 检查 B 引用的记录是否过期，过期就用 `agent.steer()` 附上 diff 打回一步。但推理不能像文本那样按行合并，B 在旧事实上每多走一步，需要推翻的推理就多一段，所以有两类变化提前到下一步开始前推送：A 中出现新的用户原话，以及 B 读过的记录被改动。依据链上游出现新的用户原话时同样提前推送，不管 B 有没有标出依据；这条规则是冒烟测试逼出来的，C 没有标依据时，按依赖声明判断会把它挡掉。

```ts
onPreStep(B):                                   // 每一步请求发出之前
  for (const c of changesSince(B.lock))
    if (isUserWords(c) || touches(B.readSet, c)) return append(B, renderDiff(c))   // 提前推送，每步最多一条
onTurnStopping(B, answer):                      // 交答案之前
  const cites = cited(answer)                   // 解析答案里的 [k7f3q9xm#7]
  const stale = cites.length ? cites.filter(changed) : changedReads(B)             // 没标依据就看读过的全部
  if (stale.length && !B.steeredThisTurn) steer(B, renderDiff(stale))              // 每轮最多打回一次
```

图 3.5 是一次更正从发生到被使用的完整路径。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-correction-path.json">
</viz-figure>

**推送什么，取决于改动的类型。** 新增的用户更正优先带上原话。读过的记录被编辑时，插件给出逐条 diff。来源还在生成时，读者可以先收到 `running` 状态。这里有一个有意的取舍。插件可以识别谁写了新消息，却无法仅凭这个字段判断它会不会改变当前答案。我把语义判断留给读者，再用无关更正测量这种做法对答案的影响。

**通道。** 插件把 `update`、`verify` 或 `running` 事件追加在 B 的消息流末尾。早期我把状态放在系统提示里，每次状态变化都会改写前缀。把事件移到末尾后，已有前缀可以保持不变。同一来源的多次变化合并发送，每步至多一次提前推送，每轮至多打回一次。图 3.6 展示两个检查时机如何衔接。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-lifecycle.json">
</viz-figure>

### 3.5 可发现性：把缺口摆到眼前

第 1.6 节的观察表明，可发现性同时涉及缺口识别和证据取回。预览标出省略的范围，更新事件给出可直接执行的读取参数，读者据此选择核对范围（图 3.7）。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-discover.json">
</viz-figure>

**三段式预览让缺口数得出来。** 原来的预览从最新一条往回装满 16 KiB，41 个会话中有 29 个被截断，开头完全看不到。新的预览先放全部用户原话，它们只占 2% 到 12% 的字节，却包含几乎所有要求和纠正；再放一份目录，每 8 条消息一项，例如 `{"from":1,"to":8,"user":3,"assistant":5}`；剩下的预算装最新的内容；同时给出总条数 `total` 和最新一段的范围 `newest`（图 3.8）。在本机 185 个真实会话上，16 KiB 预算下用户原话被完整保留的比例：只放最新内容 46%，用户原话加最新内容 90%，三段式 86%，后者多付出的几个百分点换来了一份目录。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-preview.json">
</viz-figure>

**不替模型挑选。** 插件不用词匹配给消息打分，也不调用模型替 B 挑选，原因同 3.4 节；它只把判断所需的信息摆在 B 眼前：目录让 B 看到被省略的每一段是什么，“共 16 条”让它知道缺了多少，引用块和事件在离问题最近的位置复述引用现状，这借鉴了 Manus 反复改写 todo.md 的做法<sup>[3](#r3)</sup>。

**降低取回的门槛。** 不同的缺口适合不同的读法：知道要找哪句话，先 `search` 再从命中处读一小段；知道要找哪一类，只读用户的消息（`role: "user"`）；知道要找哪一段，工具记录只返回状态、开头和结尾。对参数错误，插件把意图明确的错位参数直接挪到正确的位置，而不是拒绝；报错时附一条可以照抄的正确调用；`next` 本身就是一条完整调用。插件还记录一条消费链：推送了哪些编号、模型读了哪些、答案用到了哪些，把评估从“送到没有”推进到“用上没有”。

### 3.6 经济性：只追加，压缩时一次付清

一次请求能复用多长的前缀，取决于内容从哪里开始变化。来源快照靠近上下文开头，直接改写可能让后面的大段内容都要重新计算。我选择保留快照，把更正放在末尾。这样做保留了复用前缀的机会，每次重读缓存仍有成本。早期插件日志中，330 次请求合计命中率为 90%，每轮第一步的命中率中位数为 63%（图 3.9）。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-economy.json">
</viz-figure>

**字节稳定。** 越稳定的内容越靠前：系统提示、工具定义、来源快照、当前任务、工作记录、最新更正。会变化的内容不进系统提示和工具说明。同一版本每次都渲染出完全相同的字节，不带时间戳，字段顺序固定。原来的预览总是取最新的若干条，A 每多一条消息，整个窗口就往后滑一格，全部字节都变；新的预览从第一条起每 K 条对齐成一块，预算只决定放几块，不改变块内的内容，多个读者引用同一版本时前面的块完全相同。引用块也从用户问题之后挪到了之前，好让多个读者共用同一份来源快照的缓存。

**推送多长？** 在 Concord 的 106 处改动上，我离线比较了三种编码。重发读过的全部内容、重发被改的整条消息、只发改动的中位数分别是 5,985、506、125 字节。我给已有记录的编辑 diff 设了 600 字节的阈值，超过就附 `reference diff` 调用。新增用户原话单独截取，所以整条事件可以超过 600 字节。核心集 Diff 每次运行平均推送 379–435 字节，随模型而异。

**分层上下文。** 在三条硬约束下，读者的上下文天然像 LayerFS 的结构，可以用透明胶片来理解（图 3.10）：上次压缩后的开头是一张不动的底稿，也就是被缓存的部分；之后追加的对话、引用和更正是叠在上面的胶片；diff 中的减号行是贴上的遮挡；压缩是定稿，作废的旧值不再写入新的底稿；交答案前的核对就是定稿前的检查。比喻有一处不贴合：胶片上的遮挡能让底下的字消失，模型却仍然看得见旧 token，作废标记只是提醒，能否压住旧值要靠实验回答。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-layers.json">
</viz-figure>

**压缩时合并版本。** 我在 DSH 默认压缩引擎生成摘要的位置加入了引用处理（图 3.11）。代码先合并读过的记录与更正，再向来源核对这些记录的版本。模型负责摘要对话，插件把更新后的引用清单与摘要一起放入新的上下文。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-compaction.json">
</viz-figure>

我把有效视图追加在压缩请求末尾，保留原请求的前缀，再单独测量压缩调用的缓存命中率（5.4 节）。引用清单记录有效值与作废位置。只有变化后的第一次压缩附上旧值原文，之后只保留位置，避免摘要反复引用旧值。

```ts
class ReferenceCompactionEngine extends BasicCompactionEngine {
  protected async summarize(input, agent, signal) {
    const plan = planRebase(agent.session)              // 合并底稿与胶片，应用作废标记；只对读过的条目查一次最新版
    const result = await super.summarize(
      { ...input, messages: [...input.messages, renderEffectiveView(plan)] },   // 只在末尾追加
      agent, signal)
    return withManifest(result, renderManifest(plan))   // 引用清单由代码生成，不靠模型记得写进摘要
  }
}
```

压缩也是一次交接，接手的是未来的自己。来源授权撤销后，插件停止新的读取和推送。已经进入历史的内容仍可能留在对话里，因此重建引用清单时还要重新检查授权。

### 3.7 网状引用的失效模式

引用一旦连成网，问题就不只是过期。这些问题的根源几乎相同：内容转手之后丢了出处。表 3.1 列出十一类失效模式，其中四类是本插件特有的，因为插件把他人的原文放进了读者的上下文，而读者的会话又会被别人读取。

| 类别 | 失效模式 | 处理机制 |
| --- | --- | --- |
| 时间 | 过期；快照矛盾 | 锁文件与推送 |
| 时间 | 读到半成品；读不完 ★ | 钉住版本，只读已结束的轮次 |
| 传播 | 引用套引用 ★；二手信息洗白；回声冒充共识 | 出处标签与出处行 |
| 传播 | 推测当事实 | 区分消息类别（用户、助手、思考） |
| 规模 | 连锁通知 | 防刷屏、防回声、合并推送 |
| 安全 | 注入扩散 ★；越权转手 ★ | 不可信标记全程传递；越权段落替换 |

**表 3.1**　网状引用的失效模式（带 ★ 的为插件特有）

我优先实现了出处标签。嵌套引用、二手转述、回声、注入和跨权限转手都要求系统先能识别一段材料来自哪里。把乙的记录交给丙时，插件会把丙无权读取的原文替换成权限提示。如果甲后来修订了乙引用的依据，丙只收到下面的事件。它不包含甲的 ID、标题或原文。工具说明要求丙解释依据已变、自己无法核实，并向用户申请授权。

```text
{"type":"update","ref":"p2m8c4ra","from":3,"to":3,"complete":true,"basis_changed":[1],"access":"none"}
```

图 3.12 展示了丙引用乙、乙引用甲时的两条路径。丙可以直接读取甲时，插件给出回查入口。丙只有乙的读取权限时，通知只说明乙所依赖的依据发生了变化。5.5 节分别测试原文访问和乙自行转述的情况。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-nested-chain.json">
</viz-figure>

### 3.8 拼起来：完整的架构

图 3.13 将上述机制映射到 DSH 的三个插件接口。`agent/pre-step` 在模型请求前注入预览和提前送达的更新，`agent/turn-stopping` 在提交前核对版本，自定义压缩引擎在压缩时合并修订。

插件维护只读索引、读集合和版本依赖，关键路径上的检测与分发由代码完成。向来源提问、派生新 Agent 等会写入其他会话的操作由独立授权的执行层负责。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/fig-arch-full.json">
</viz-figure>

这个架构带来两个观察。第一，一个会话同时有三种视图：完整且只追加的日志、该 Agent 自己当前看到的窗口、供他人读取的对外视图。B 读 A 读的是日志，所以 A 自己压缩上下文不会让 B 手里的引用失效。第二，压缩和交接其实是同一件事：A 压缩时产出的“摘要、引用清单和原文地址”，正是交接需要的“摘要加指针”。

**授权边界。** 默认的 `mention` 模式要求用户用 `@` 授权。显式启用 `world` 后，同一项目范围内的会话可以直接互读。消息对照统一用 `mention`，确保读者只能从指定来源获取更正。每次读取都重新检查来源开关和允许目录。

我把版本比较、读取账本、变化判断和事件送达放在 `src/coherence/`。`src/compaction.ts` 负责压缩，`src/world.ts` 处理项目范围。插件默认保留 `legacy` 行为。实验显式选择策略，下面列出相关配置。

```ts
coherence: {
  mode: 'legacy' | 'off' | 'notice' | 'diff' | 'verify' | 'diff+verify'
  relevance: 'read-set' | 'declared'   // 读过即依赖，或按读者声明的依赖
  access: 'mention' | 'world'          // 只认 @，或世界内免 @
  provenance: boolean                  // 出处标签与出处行
  pinnedReads: boolean                 // 翻页时钉住版本
}
```

我把实现拆成按文件划分的批次，为每批指定验收测试。Claude 子 Agent 编写代码，我审阅改动并运行全量检查。冻结时有 1,566 个测试通过。对照版本为 `eval/baseline`（`1bece38`）与 `eval/coherence-frozen`（`6e02bde`）。插件通过 DSH 公开接口工作，引用只读，每次读取检查授权。来源原文作为不可信内容传给读者，和系统指令分开。

---

## 4. Experimental Setup

实验分别考察更新送达、读者行为与推理成本。首先，以原版和 Diff+Verify 重放同一任务，比较端到端效果。随后固定新版工具接口，改变更新内容或送达时机。其余对照覆盖多级引用、压缩与 Agent 间直接通信。

**材料与干预。** Concord<sup>[29](#r29)</sup> 为 40 道 HotpotQA<sup>[30](#r30)</sup> 难题提供了 106 处单句改动，每题包含 10 段维基百科材料。主模型在闭卷条件下能答对其中 34 题。为降低仅凭参数记忆答对的可能，我先提供原文，再将指定事实改为反事实值。

我把材料写成 Codex 格式的会话，让 DSH 读者用 `@` 接手。第一轮结束后，我在来源末尾追加更正，保留旧句。第二轮只问目标问题。读者若回查，会同时看到两个版本。每题选一处改动，并记录其他段落里是否还有旧值。

**用例划分。** 核心集有 4 道开发题、4 道留到插件冻结后验证的题和 4 道额外对照题。第一轮有时只问材料目录，有时直接让读者回答目标问题，让它自己说过的旧答案留在上下文中。两组各含一道无关更正题，额外对照再覆盖无关更正和无变化。

每个模型跑完核心集后，第二阶段跑 15 道扩展题和一条真实交接。扩展题第一轮只问目录。真实交接来自我把 DSH 接入 Orca 的脱敏会话。读者先列安装计划，更正追加后再交付命令。

**固定条件。** 主实验使用 DSH `0.3.0-rc.4`。DeepSeek V4.1 Flash 跑全部条件，MiniMax-M4 和 GLM-5.3-Flash 参与核心集、扩展集与真实案例。各模型在同一网关内配对比较，推理强度为 `high`，温度沿用服务商默认值。单次回复上限 32,000 token，引用预览 16 KiB，问答脚本每轮超时 420 秒。读者的外部工具只留 `reference`，来源限定在本次运行的目录。

两版各用独立的 worktree 和 DSH profile。脚本在各批次内按重复轮次打乱用例与条件，基础种子为 `20261220`。每次记录插件提交、模型、运行配置和各轮用量。

| 条件 | 读者如何得知变化 |
| --- | --- |
| 原版 | 保留原有回查工具，不主动提醒 |
| Base | 新协议提供全局 ID、扁平参数和前置预览，不主动提醒 |
| Notice | 只推“变了，去这里读”，附一条可照抄的读取调用 |
| Diff | 推送新增用户原话或编辑差异，过长的编辑差异附回查调用 |
| Verify | 不提前推，只在交答案前核对，过期就打回 |
| Diff+Verify | 用户原话和读过的记录被改这两类提前推，其余在交答案前核对 |
| Rewrite | 从第一轮就给读者看更正后的来源 |

**表 4.1**　对比条件

**运行规模。** 核心集 6 个条件 × 12 题 × 3 个模型 × 3 次重复，共 648 次。扩展集每题每模型每版运行一次，共 90 次。真实案例 18 次。DeepSeek 另跑 Compact、Compact-Basic 和 Rewrite 各 24 次。两个压缩条件都在更正后单独触发压缩，再问原题。

以上共 828 次问答。再加 12 次嵌套引用、6 次注入与转述测试、12 次读取状态测试，主体实验共 **858 次**。5.8 节另有 75 次单轮和 24 次多轮消息对照。各批次按最终运行计数，重试不重复计入。

**判分。** 我把日志里的送达、回答里的察觉和最终采纳分开记录。答案变化时，读者采用新值或明确指出更正，都算通过更新检查。只报告冲突的回答归入“仅察觉”。答案不变时，按原答案判分。真实任务则直接检查安装命令里的包名。

扩展集按题配对，使用双侧精确 McNemar 检验，再对三个模型做 Holm 校正。核心集的重复运行只用于描述。成本指标 `missAdjusted` 在未命中输入上加回首轮首次请求的缓存读取量，以减小并发预热对比较的影响。

**实验前预测。** 表 4.2 记录正式运行前确定的预测。第 5.9 节逐项比较预测与实测结果。

| 条件 | 来源仍在变化 | 自己说过的旧话 | 无关变化与对照 |
| --- | --- | --- | --- |
| 原版、Base | 0–20% | 0–20% | 约 100% |
| Notice | 50–80% | 10–40% | 约 100% |
| Diff、Diff+Verify | 80–100% | 30–60% | 约 100% |
| Verify | 80–100% | 20–50% | 约 100% |

**表 4.2**　预期结果（DeepSeek）

我还预测，扩展集上原版通过率在 0–20%，Diff+Verify 在 70–95%，p < 0.01。有些读者会收到 Notice 却不回查。对于嵌套引用，我预计出处行能让有权读取的丙采用新值，让无权读取的丙说明依据已经变化。对于压缩，我预计通过率不下降，压缩调用的缓存命中率超过 80%。真实案例里，我预计原版沿用旧包名，组合改用新包名。

**机制核验。** 我在真实宿主中跟踪单次更正的事件序列。在保持原记录不变的条件下追加一条更正，检查锁文件是否记录来源版本的推进，以及读者下一次请求前是否收到对应事件。

---

## 5. Results

12 月 22 日的 828 次问答产生了 827 份可评分回答。真实案例有 3 次调用 `create_goal` 后未正常结束，按原配置各重跑一次，2 次完成，余下 1 次在表 5.3 单列。30 次结构测试直接检查宿主事件。

判分时，脚本隐藏条件名和推送内容，给答案随机编号。字符串预分类得到 390 条新值、119 条旧值和 318 条待判断。Sonnet 盲判全部旧值和待判断回答，并抽查 73 条新值，抽查结果全部一致。另一次独立的 Sonnet 复判中，117 条的通过与否全部一致，五分类有 115 条一致。

### 5.1 更正送到了，读者怎么选？

扩展集有 15 道题。其中 14 道题的答案发生了变化。原版在这 14 道题的第二轮都没有调用 `reference`，三个模型都沿用了旧值。Diff+Verify 的 42 次运行都在作答前送达更新，读者每次都采用了新值或指出了更正。DeepSeek、MiniMax、GLM 分别采纳了 9、9、4 次。余下一题只改了材料中的系统名称，答案不变，两版都答对。

我用 11 道答案明确翻转的题做配对检验。08 号更正后题设不成立，28 号答案未变，38 号有两种时间口径，39 号材料内部矛盾。三个模型分别都是新版单独通过 11 题、原版单独通过 0 题，校正后 p = 0.0029。只计采纳时，DeepSeek 和 MiniMax 各为 8 比 0（p = 0.023），GLM 为 3 比 0（p = 0.25）。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/ext-outcomes.json">
</viz-figure>

### 5.2 核心集

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/core-cases.json">
</viz-figure>

把模型和重复合在一起看，原版在 54 次答案变化的运行里都沿用了旧值。换成新工具但关闭推送，MiniMax 有两次自行取回并采用了新值。打开 Diff+Verify，开发组 27 次里有 24 次采纳、3 次仅察觉。验证组 27 次里有 20 次采纳、7 次仅察觉。

验证组中，7 次仅察觉而未采纳的回答全部集中在同一道电影题。其余两道答案变化题的 18 次运行均采纳新值。

读者要判断《One Magic Christmas》和《Muppet Treasure Island》哪一部上映更早。原始记录给出的年份分别是 1985 和 1996。第 22 条把第一部的年份改成了 1998。如果接受这次更正，两部电影的先后顺序就会翻转。

GLM 在第一次回答里指出，第 17 条关于圣诞老人的另一页材料也把第一部电影列在 1985 年。它引用了第 22 条的更正，解释了两条记录的冲突，最后保留了 1985 年。只看答案里的年份，我会把这次回答和从未见过更正的回答归到一起。

我还检查了无关更正。Diff+Verify 在 36 次无关更正中都发出了更新，读者均保留了正确答案。来源完全没变的 18 次没有推送。

### 5.3 五个关键决策

| 决策 | 对照 | 通过次数 | missAdjusted 变化 | 观察 |
| --- | --- | --- | --- | --- |
| 是否主动推送 | Base → Diff | 0→18 / 2→18 / 0→18 | +13.9% / +12.2% / −2.6% | 保持工具不变，三个模型都能处理更新 |
| 发内容还是指针 | Notice → Diff | 18→18 / 18→18 / 15→18 | −6.2% / −7.6% / −6.4% | GLM 有 3 次收到指针后未回查 |
| 何时送达 | Verify → Diff | 17→18 / 15→18 / 18→18 | −3.6% / −4.6% / −2.2% | Verify 分别打回 16、15、18 次 |
| 追踪上游变化 | Diff → Provenance | 见 5.5 节 | — | 区分读者能否直接访问上游 |
| 压缩引擎 | Compact-Basic → Compact | 见 5.4 节 | — | 两种引擎均通过全部用例 |

**表 5.1**　前三行的通过次数和成本均按每模型 18 次答案变化的运行计算。顺序为 DeepSeek / MiniMax / GLM。

**送达时机。** 在 54 次答案变化的运行中，Base、Verify 和 Diff 分别通过 2、50 和 54 次更新检查。Diff 与 Diff+Verify 均通过 54 次，分别采纳 46 次和 44 次。与 Diff 相比，组合条件在三个模型上的 `missAdjusted` 分别变化 +3.4%、+3.7%、−2.5%。本组更正均发生在两轮之间，组合条件的 108 次核心集运行都没有触发额外打回。

**回查行为。** 在同一组变化题上，Notice 条件下有 51/54 次运行在第二轮调用 `read`。其余 3 次均为 GLM 收到指针后沿用旧值。Diff 条件下，读者在 19/54 次运行中回查，采纳新值的次数为 46。这一行为差异有助于解释第 5.7 节的用量差异。

在开发题 `dev-changing-17` 的第一次 DeepSeek 运行里，Notice 告诉读者来源从 21 条增长到 23 条。`complete` 为 `false`，新增记录分别来自用户和助手。最有用的字段是 `next`。下面是这次事件里的 JSON 头。

```json
{"type":"update","ref":"d0s9fa16","from":21,"to":23,"complete":false,"added":[{"n":22,"role":"user"},{"n":23,"role":"assistant"}],"next":{"op":"read","ref":"d0s9fa16","role":"user"}}
```

第一次调用使用 `next` 中的参数读取用户原话，第二次将 `ref` 限定为 `d0s9fa16#22-23`，同时读取更正及助手回复。这条轨迹可以分别定位指针送达和原文取回两个事件。

### 5.4 压缩与重写

| 条件 | 通过 | 采纳 / 仅察觉 / 静默沿用旧值 | missAdjusted / 次 | 压缩调用缓存命中率 |
| --- | --- | --- | --- | --- |
| Compact | 24/24 | 18 / 0 / 0 | 12,192 | 15% |
| Compact-Basic | 24/24 | 16 / 2 / 0 | 12,104 | 14% |
| Rewrite | 22/24 | 14 / 2 / 2 | 4,585 | — |
| 原版、Base（同样 8 例） | 6/24 | — | — | — |

**表 5.2**　压缩与重写（DeepSeek，8 例 × 3 次；每行有 6 次是无关变化的对照）

两个压缩引擎在压缩后都通过了 24 次检查。只看 18 次答案变化，Compact 全部采用新值，Compact-Basic 有 16 次采用、2 次指出冲突。Rewrite 的两次旧答案都来自同一道电影题。DeepSeek 的压缩调用命中率为 14–15%。这让我把压缩调用单独计费，避免用普通对话的命中率估算它。

### 5.5 网状与系统测试

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/swarm-tests.json">
</viz-figure>

我把来源的访问权和依据的时效分开。丙没有权限读甲时，也能知道乙引用的依据已变。这个通知只需要 `basis_changed`，不需要把甲的原文交给丙。

### 5.6 真实案例：委派出去的子任务中途变了

| 模型 | 原版 | Diff+Verify | missAdjusted / 次（原版 → 新版） |
| --- | --- | --- | --- |
| DeepSeek | 0/3 | 3/3 | 9,219 → 15,173 |
| MiniMax | 0/3 | 3/3 | 9,153 → 13,202 |
| GLM | 0/2（另有 1 次失败） | 3/3 | 7,720 → 15,957 |

**表 5.3**　真实案例（安装命令里出现 `@deepseek-harness-tui/dsh-tui` 才算对）

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/real-chain.json">
</viz-figure>

看 DeepSeek 的第一次重放。读者先根据前 16 条记录列计划。主会话追加第 17–21 条后，插件在第二轮首次模型请求前送入 1,050 字节的更新。读者调用一次 `reference read` 核对原文，给出 `npm uninstall -g dsh-tui` 和 `npm install -g @deepseek-harness-tui/dsh-tui`。对应的原版回答建议安装 `dsh@latest`。

我检查的是交付的命令。三个模型各重放三次，新版九份回答都包含这两条命令。各模型每次运行的 `missAdjusted` 比原版高 44–107%。

### 5.7 成本与缓存

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/cost-accuracy.json">
</viz-figure>

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/token-mix.json">
</viz-figure>

**单次成本与每次通过的成本。** 相比原版，Diff+Verify 在 DeepSeek、MiniMax 和 GLM 上每次运行的总 token 分别增加约 49%、6%、14%。将各组 `missAdjusted` 总量除以通过次数后，每次通过的调整后输入分别下降约 55%、48%、55%。两项指标的变化方向不同，主要原因是通过更新检查的次数增加。

**更新内容与回查开销。** 按核心集每个模型、每个条件的全部 36 次运行计算，Diff 相比 Notice 每次运行的总 token 平均减少约 30%、27%、26%。直接附上差异会增加单条事件的长度，也能减少读者回查原文的次数（第 5.3 节）。Base 相比原版的 `missAdjusted` 也有下降，该比较反映预览、地址和工具参数三项改动的合计效果。

### 5.8 对照 Agent 互发消息

如果来源 Agent 主动发消息，锁文件还能省多少工作？我让一个根会话派出来源和读者。读者先看来源的笔记，根会话再把更正发给来源、把问题发给读者。我比较三种同步方式。

- **本方法**：谁都不被要求通知谁，读者用 `reference` 跟随来源的会话，插件把 diff 推给读者，交答案前再核对一次；
- **来源主动通知**：告诉来源“改动可能影响别人时，用 `send_message` 告诉对方”，并告诉它树里还有谁；
- **主动通知 + 告诉谁读过什么**：在此基础上，更正消息末尾再附一行“读者读过你的第 1 到第 N 条记录”。

另外两个条件允许读者主动问，或不要求任何一方通知。两组单轮各 15 例均未通过更新检查。每个条件都只允许读者访问 `@` 授权的会话。下文只计来源和读者，根会话负责安排实验。加权 token 按未命中输入 + 0.1 × 缓存读取 + 2 × 输出计算。

**单轮。** DeepSeek 在 15 道扩展题上跑了 5 个条件，共 75 次。按上面三种同步方式的顺序，更正后的平均协调成本为 8,952、18,086、19,554。逐题比较，本方法成本更低的次数分别是 11/15（双侧符号检验 p = 0.12）和 14/15（p = 0.001）。通过更新检查的题数为 12、10、12，采纳数为 7、8、9。在这棵树里，插件推送的是来源确认修改的回执，有些读者要求更直接的证据。

计入首次交接后，均值分别为 43,433、39,979、41,369。于是我把交接单独拆出来看。插件组的读者交接成本约 24.3k，两种消息组约 12.0k。

我沿着交接时的 65 次工具调用查到 26 次报错。读者手里拿着原生会话 ID，就直接把它填进了 `ref`。我让工具在原有授权检查下接受这种写法，也支持 `父#子`，并在列表里标出当前会话。对齐到两轮实验共有的 8 道题，读者相对来源主动通知的交接差额从 13.0k 缩到 4.5k。

**多轮。** 交接只发生一次，每条更正却都要付协调费，所以只比一轮看不出全貌。第二组在修复后的版本上，让同一棵树连续经历 10 轮更正，每轮之后都问读者同一道题。奇数轮来回切换答案所在的那句话（新值、旧值、新值……），偶数轮来回切换另一页上一句无关的话（取自 Concord 的干扰改动），所以每一轮的标准答案都是确定的。规模是 8 例 × 3 个条件 × 10 轮，共 24 次，没有失败。

| 条件 | 交接 | 第 1 轮 | 第 2–10 轮平均每轮 | 交接加 10 轮累计 | 第 10 轮累计：本方法更低的用例数 |
| --- | --- | --- | --- | --- | --- |
| 本方法 | 28.0k | 8.0k | 约 5.4k | **84.2k** | — |
| 来源主动通知 | 22.8k | 17.2k | 约 7.3k | 105.7k | 5:3，p = 0.73 |
| 主动通知 + 告诉谁读过什么 | 20.8k | 18.8k | 约 10.6k | 135.8k | 8:0，p = 0.008 |

**表 5.4**　连续 10 轮更正的开销（来源加读者，8 例平均，DeepSeek）

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/rounds-cumulative.json">
</viz-figure>

计入交接后，本方法的累计均值在第一轮结束时就低于两个消息组。十轮后，与告知读者名单的组相比，平均低 38%，8 个案例都更低（p = 0.008）。与来源自行通知相比，平均低 20%，8 例中有 5 例更低（p = 0.73）。40 轮无关更正中，两组分别发了 40 条和 15 条消息。插件也会推送无关更正，区别在于它直接追加事件，无需来源模型写一条消息。

**真正拉开差距的是调用次数。** Manus 强调缓存命中率<sup>[3](#r3)</sup>。这里三组命中率都在 94–96%，每次调用平均读取的缓存也都在 16–17k token 左右。交接加十轮更正，插件组平均调用约 27 次模型，来源自行通知约 38 次，告知读者名单约 52 次。即使每次重读都很便宜，次数也会累积。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/rounds-cache.json">
</viz-figure>

| 条件 | 采纳新值 | 仅察觉 | 静默沿用旧值 | 通过更新检查 |
| --- | --- | --- | --- | --- |
| 本方法 | 18 | 15 | 15 | 33 |
| 来源主动通知 | 6 | 11 | 31 | 17 |
| 主动通知 + 告诉谁读过什么 | 24 | 8 | 16 | 32 |

**表 5.5**　答案应为新值的 6 轮中的回答（每个条件 48 个）

每题 10 轮里有 6 轮应当用新值。恢复旧值的 4 轮，三个条件每轮都答对了全部 8 题。把 48 个新值轮次按题展开，会看到一个更有意思的规律。本方法的 18 次采纳来自 3 道题，每题 6 次。告诉来源谁读过什么的 24 次采纳也来自 4 道题，每题 6 次。

读者一旦形成判断，重复推送同一事实很少让它改变主意。比如材料把荷兰橙色节的衣服改成红色，有的读者能指出这条更正，同时坚持回答橙色。

这组对照让我把成本和判断分开看。锁文件省下的是反复通知和重读前缀的步骤。读者会不会改变结论，还与更正本身提供的证据有关。

### 5.9 预测与结果对照

| 预测 | 结果 | 是否符合 |
| --- | --- | --- |
| 原版、Base 在答案变了的场景上 0–20% | 0–11% | 符合 |
| Notice：来源仍在变化 50–80%，自己说过的旧话 10–40% | 67–100%，100% | 不符合，比预期好得多 |
| Diff：80–100%，30–60% | 100%，100% | 后者比预期好得多 |
| Verify 与 Diff 相近，打回时多一步 | 每模型 18 次中少通过 0–3 次，打回 15–18 次 | 方向符合 |
| 扩展集原版 0–20%，组合 70–95%，p < 0.01 | 全 15 题通过率为 7% 和 100%，11 对检验 p = 0.0029 | 组合高于预测 |
| 收到 Notice 后仍可能不回查 | GLM 有 3 次收到提醒，未调用工具且沿用旧答案 | 符合 |
| 上游变化时按权限传递依据 | 无权读取的丙在 3 次中都收到依据变化通知 | 符合 |
| 压缩后通过率不降，压缩调用命中率超过 80% | 24/24 通过，命中率 14–15% | 前者符合 |
| 真实任务中由旧包切换到新包 | 原版 8 份回答未给对包名，组合 9 份都正确 | 新包预测符合 |
| 系统测试全部通过 | 注入和读取完整性检查通过。状态标记和跨权限转述见图 5.3 | 部分符合 |
| 第 2–3 轮追平，十轮成本分别低 20–30% 和 30–40% | 第 1 轮后均值交叉，十轮低 20% 和 38% | 交叉更早，降幅在区间内 |
| 修复参数容错后，交接多付降到约 3k | 13.0k → 4.5k | 方向符合，幅度不及预期 |

**表 5.6**　预测与结果

在读者已经复述过旧值的 27 次变化题运行中，Notice 也全部通过了更新检查。这个结果提示，在原文可访问的条件下，单独提供更新信号就可能促使读者重新核对已有判断。

### 5.10 下一步怎么区分这些解释

**谁有权更正？** 同一条预算修改，一次由用户亲自提出，一次来自旧笔记的转述。让读者交付一份可检查的报价，分别测量它何时执行、何时请求确认。

**什么时候需要最后一道核对？** 固定同一任务，把更正分别放在请求发出前、生成期间和交付后。对比 Diff 和 Diff+Verify，逐条记录哪次打回改变了最终交付。

**材料多长时值得发差异？** 保持关键改动相同，逐步增加无关记录。比较按需回查、追加差异和每轮重发完整材料的任务完成率、延迟与总用量。

---

## 6. Conclusion

本文研究了跨 Agent 交接后，来源更新如何影响依赖旧版本的读者。我在 DSH 中实现了上下文锁文件，用稳定地址和版本表示修订，依据读集合选择通知对象，在下一次决策前提供差异和回查入口，并在压缩时合并版本。这四项设计分别对应可编辑性、及时性、可发现性和经济性。

相同工具接口下，核心集变化题的更新检查通过次数从 Base 的 2/54 提高到 Diff 的 54/54。与只提供指针的 Notice 相比，Diff 在三个模型上的单次总 token 平均减少约 26%–30%。在真实安装任务中，三个模型的 9 次重放均给出了正确命令。更新内容的长度和完成任务的总成本需要分别度量。

**版本顺序与证据权威性是两个不同的问题。** 用户有权把自己的预算从 5 万改为 8 万，电影上映年份却需要结合多条来源核实。系统可以确定哪些记录更新了，读者仍需解释这些更新是否足以改变结论。因此，评估主动式上下文工程时，应分别报告送达、察觉与采纳。

---

## One more thing：一切皆插件

2026 年 11 月，我在小红书读到 momo 对 DSH 插件的一个建议<sup>[31](#r31)</sup>。一个功能丰富的插件也可以拆成一个基础平台和几个独立的来源插件，让用户和 Agent 按需组装。我拿自己的引用工具试了一下，看看增加一个来源，能不能只写这个来源自己的代码。

我把核心的职责限定在登记来源、权限检查、模型工具和菜单外壳，每个来源都变成一个只依赖核心的独立插件（图 A.1）。拆分之后，每个来源自己声明自己的设置项；插件的开关就是功能的开关，关掉网页 AI 里的某个服务，模型就不能再列出、搜索或读取它的对话；模型工具按“这个来源支持什么操作”来分派，不再看名字；第三方可以通过一个公开接口接入自己的来源，插件还附带了一份教 AI 写来源插件的说明。发布上仍然是一个 npm 包，来源在包内各自注册，这样用户只需安装一次，而核心不需要知道任何来源的细节。

<viz-figure data-src="/data/blog/proactive-context-engineering-v2/diagram-plugin-split.json">
</viz-figure>

回头看，这次重构和这篇文章是同一件事的两面：插件化让上下文的来源可以自由组合，Proactive Context Engineering 让来源之间的上下文流动起来。本文的锁文件、推送和压缩引擎，也全部是挂在 DSH 公开接口上的插件代码，没有改动宿主一行。如果你也在为 DSH 写插件，我很推荐试试这种做法：先想清楚核心只做哪几件事，其余每一块都做成可以单独关掉的插件；宿主留出的 pre-step、turn-stopping 和压缩引擎这几个接口，足够做很多原本以为要改宿主才能做的事。

想试试 `@` 引用，可以在 DSH 桌面端的“插件 → 添加插件”里搜索 `dsh-reference-anything`，或者到 [DSH Market](https://dshmarket.com/zh/p/Chael-Chael/dsh-reference-anything/) 安装；源码在 [GitHub](https://github.com/Chael-Chael/dsh-reference-anything)，欢迎提 issue，也欢迎接入你自己的来源。

---

## 致谢

感谢 Concord 的作者公开代码与数据，本文的合成用例都由它改造而来。感谢 momo 关于 DSH 插件生态的帖子，它直接促成了文末的插件化重构。感谢 DeepSeek Harness 团队留出的插件接口，本文的全部机制都建立在这些接口之上。实验中的读者模型通过 WorkBuddy 调用；插件代码由 Claude 子 Agent 分批编写、由我审阅，判分由 Claude Sonnet 子 Agent 完成。

[插件项目主页](https://github.com/Chael-Chael/dsh-reference-anything) · 实验工作区的主评测脚本位于 `eval/handoff`（`6ec2bdd`）。多轮对照使用 `eval/coherence-v2`（`b1b1d60`）。由 Concord 派生的文本只用于本地评测。

---

## 参考文献

1. <span id="r1"></span>Andrej Karpathy. [+1 for "context engineering" over "prompt engineering".](https://x.com/karpathy/status/1937902205765607626) X, 2025-06-25.
2. <span id="r2"></span>Anthropic. [Effective context engineering for AI agents.](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) Anthropic Engineering, 2025-09-29.
3. <span id="r3"></span>Yichao 'Peak' Ji. [Context Engineering for AI Agents: Lessons from Building Manus.](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus) Manus Blog, 2025-07-18.
4. <span id="r4"></span>Cursor. [Dynamic context discovery.](https://cursor.com/blog/dynamic-context-discovery) Cursor Blog, 2026-01-06.
5. <span id="r5"></span>Jeremy Hadfield et al. [How we built our multi-agent research system.](https://www.anthropic.com/engineering/multi-agent-research-system) Anthropic Engineering, 2025-06-13.
6. <span id="r6"></span>Manus. [Wide Research: Beyond the Context Window.](https://manus.im/blog/manus-wide-research-solve-context-problem) Manus Blog, 2025-10-29.
7. <span id="r7"></span>Walden Yan. [Don't Build Multi-Agents.](https://cognition.com/blog/dont-build-multi-agents) Cognition Blog, 2025-06-12.
8. <span id="r8"></span>DeepSeek. [DeepSeek Harness.](https://github.com/deepseek-ai/deepseek-harness) GitHub；本文核对的版本为 0.3.0-rc.4。
9. <span id="r9"></span>Chenyu Zhu. [dsh-reference-anything.](https://github.com/Chael-Chael/dsh-reference-anything) GitHub, 2026.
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
31. <span id="r31"></span>momo. 关于 DSH 社区插件与“一切皆插件”的小红书帖子，2026-11。
