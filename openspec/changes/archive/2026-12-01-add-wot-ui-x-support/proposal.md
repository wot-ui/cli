## 背景

使用 Wot UI X 的 uni-app x 项目目前会从 Open Wot 收到经典 Wot UI 的查询结果，两个组件库相同的 `wd-*` 标签和版本号容易让开发者和 Agent 套用错误的 API。Open Wot 需要随包提供 X 版离线知识，并在 CLI 与 MCP 入口明确选择组件库。

## 变更内容

- 从上游 Wot UI X 的版本清单、组件文档与示例生成独立离线快照，首批覆盖 `@wot-ui/x` `2.5.0`。两个组件库按各自版本更新数据并随 npm 包发布。
- CLI 增加 `--library <ui|x>`，识别当前项目的 `@wot-ui/x` 和 `uni_modules/wot-ui-x`，支持查询 X 版组件列表、API、文档、示例、主题变量和可用的更新记录。仅识别到 X 时自动选用 X，识别到两套库时提示显式选择。
- MCP 现有查询和检查工具增加可选 `library` 参数。已有调用继续使用经典库，Agent 可以显式获取 X 版资料。
- CLI 的 `doctor` 识别 X 的安装来源，`usage`、`lint` 和 MCP `wot_lint` 在选用 X 时覆盖 `.uvue` 文件，提供组件用法与静态检查结果。

## 能力

### 新增能力

- `wot-ui-x-support` 支持离线提取与发布、CLI 和 MCP 选库与版本解析，以及 uni-app x 项目诊断和静态检查。

### 修改能力

现有 OpenSpec 能力的契约保持兼容。

## 影响范围

- 影响 `scripts/`、`data/`、CLI 查询与诊断、MCP 查询工具和提示词、发布数据检查及对应测试。经典库现有命令、MCP 参数、响应结构和数据文件名继续可用。
- 在 `README.md` 增加 X 查询、双库项目和数据更新示例，官网 `/docs` 继续读取 README。
- 首期范围为组件知识和静态检查。uni-app x 项目脚手架、UTS 类型检查、平台编译与真机验证、Agent 安装流程和已同步的两个迁移 Skill 均留在本变更范围之外。
