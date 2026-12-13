# skilltrace

**把 agent 会话变成可复用的 skill。**

[English](README.md) · [MIT](LICENSE)

同一个「改代码 → 跑测试 → 提交」流程，你已经在不同会话里做过很多遍。命令、失败的尝试、先改哪个文件，全都留在本机会话记录里；凭记忆手写 skill，反而把这些证据丢了。

**skilltrace** 读取本机会话记录，找出重复成功的工作流，生成一份可审阅的 `SKILL.md` 草稿，带工作流、验证步骤、坑点和脱敏后的证据表。

- **只在本机跑。** 不上传、不需要 API key、没有遥测。
- **有证据。** 每份草稿都标注来自哪些会话。
- **隐私优先。** 默认不写 prompt 原文；密钥和 home 路径会脱敏。
- **不需要 LLM。** 解析、聚类、渲染全部是确定性的。

## 演示

~~~text
$ node bin/skilltrace.mjs scan test/fixtures --no-color
skilltrace 0.1.0
5 files · 5 sessions · 5 episodes · 1 candidates

#1 wf-c2ea6c5b  2 sessions  72/100  100% success
   Workflow: bash:git status → bash:npm test → read → edit → …
   bash:git status → bash:npm test → read → edit → bash:npm test → bash:git add → bash:git commit → ba…
   draft: skilltrace draft wf-c2ea6c5b

Review drafts before committing. Redaction is best-effort.
~~~

生成的是普通 skill：

~~~markdown
---
name: fix-auth-test
description: Use when a task involves: bash:git status → bash:npm test → read → edit → …. Reconstructed from 2 sessions (100% success).
---

# Recurring workflow: bash:git status → bash:npm test → read → edit → …

## Workflow
1. **bash:git status** — `git status --short`
2. **bash:npm test** — `npm test -- --runInBand`
3. **read** — `src/auth/session.js`
4. **edit** — `src/auth/session.js`
...
~~~

没有 prompt 原文、token 或 home 路径。

## 快速开始

~~~bash
git clone https://github.com/Tommy639/skilltrace.git
cd skilltrace

# Node 20+ 可读普通 JSONL；Node 22.15+ 可直接读 .zstd
node --version

# 扫描默认目录
node bin/skilltrace.mjs scan

# 只看 Claude Code，输出 JSON
node bin/skilltrace.mjs scan ~/.claude/projects --json --top 5

# 为某个候选生成草稿
node bin/skilltrace.mjs draft wf-c2ea6c5b test/fixtures --name fix-auth-test

node bin/skilltrace.mjs --help
~~~

没有构建步骤，也没有运行时依赖。目前还没发布到 npm，先 clone 后运行。

## 支持哪些记录

| 来源 | 默认路径 | 读取内容 |
| --- | --- | --- |
| dsh | `~/.dsh/sessions` | zstd 或普通 JSONL，turn 事件、tool call/result、`execute` 里的嵌套调用 |
| Claude Code | `~/.claude/projects` | 带 `tool_use` / `tool_result` 的 JSONL |
| Codex | `~/.codex/sessions` | rollout JSONL 中的 `function_call` / `function_call_output` |
| 通用 | 你传入的任意路径 | 常见 `tool` / `name` / `arguments` 结构的 JSONL |

用 `--source dsh`、`claude`、`codex` 或 `generic` 限定格式；`skilltrace sources [paths...]` 只打印识别结果，不做聚类。

## 怎么判断

1. **解析**：每个包含工具调用的用户 turn 变成一个 episode，并记录是否成功完成。
2. **归一化**：工具调用变成稳定签名，例如 `bash:npm test`、`read`、`edit`、`grep`、`skill:name`、`mcp:open`；dsh `execute` 里的嵌套调用会尽量展开。
3. **聚类**：40% 共享步骤 + 20% 步骤顺序 + 40% 意图关键词。工具序列相同但意图无关会被拒绝；少于 4 个不同步骤的短流程需要更高阈值。
4. **要求证据**：至少两个不同会话，并通过 cohesion 门槛；单个长会话不算。
5. **生成**：代表性工作流、验证命令、坑点、安全提示和证据表。

排序分数是 `100 × (0.35 频率 + 0.30 成功率 + 0.20 凝聚度 + 0.15 新近度)`。分数只用于排序，不代表 skill 一定好。

## 隐私

- **不联网。** 没有网络代码，也不调用模型。
- **默认不写 prompt。** 草稿只包含脱敏后的命令、路径和错误文本。
- **需要时再开** `--include-prompts`。即使开启也会脱敏，但 prompt 常含个人信息，分享前必须自己看一遍。
- **模式脱敏**覆盖 GitHub/npm token、`sk-` key、AWS key、Slack token、JWT、`key=value` 凭据、Bearer、URL 里的凭据、邮箱、中国大陆手机号、IPv4、长 hex 和 home 目录。
- **脱敏是尽力而为。** 姓名、客户记录、学生信息和不常见格式的密钥可能漏掉。提交前一定审阅。

只读你传入的会话文件，或上面三个默认目录；不读环境文件、shell history 和代码仓库。

## 真实数据验证

第一版在真实的 17 个会话、114 个 episode 的本机 dsh 记录上跑，冒出一个 3 会话的 `mkdir → write → python3` 候选。看证据发现是三个不相关的内容生成任务，只是工具碰巧一样。加上关键词门槛和更严格的短流程阈值后，这个误报消失了；默认扫描剩下一个 2 会话、70/100 的候选。

这就是设计目标：**宁可少，也要有证据，不喂一堆猜测。** 合成 fixture 仍稳定产出 1 个 72/100 的候选。

真实会话生成的草稿在 skillcheck 下拿到 **100/100 A+**，默认草稿里没有 prompt 原文、token、邮箱或 home 路径。

## 它不是什么

- 不是自动发布器：草稿要人审阅后提交。
- 不是语义摘要器：换个说法描述同一任务，可能聚不到一起。
- 不是隐私扫描器：模式脱敏不能证明一份记录绝对安全。
- 不能替代测试：草稿记录「发生过什么」，不证明「什么是对的」。

## 边界

- 聚类是启发式，短而通用的工具链仍可能误报。
- episode 以 turn 为单位，跨多个 turn 的工作流不会自动拼接。
- dsh `execute` 的嵌套代码是启发式解析，特殊引号可能漏步骤。
- `.zstd` 需要带 zstd 的 Node 或外部 `zstd`；否则跳过并警告。
- 未知格式回退到通用 JSONL 解析。

## 开发

~~~bash
node --test                       # 19 个测试
node bin/skilltrace.mjs scan test/fixtures --no-color
node bin/skilltrace.mjs draft wf-c2ea6c5b test/fixtures --out /tmp/skilltrace-draft
~~~

仓库自带 [`skills/skilltrace/SKILL.md`](skills/skilltrace/SKILL.md)，skillcheck 评分 100/100。

## License

MIT © 2026 Tommy639