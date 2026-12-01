## 1. 上游来源与 X 离线数据

- [x] 1.1 核对 `@wot-ui/x` `2.5.0` 的 npm 制品与候选上游发行提交，记录包版本、完整提交号和文档来源。选取 Button、Popup、Input 作为数据对照样本。
- [x] 1.2 为 `scripts/extract.ts` 增加 X 提取入口，验证包清单和请求版本，解析 X 文档的组件契约、代码块及可关联的 `.uvue` 示例，检查公开标签与组件清单。
- [x] 1.3 提取 X 的公开主题令牌和模块更新记录，验证令牌来源、缺失项和历史版本保真，覆盖经典版同名组件不可混入 X 数据的情形。
- [x] 1.4 生成 X 精确与默认快照，更新 X 版本索引并保留经典数据。以重复执行、缺目录及版本不一致验证更新边界，确认经典自动同步沿用原路径。
- [x] 1.5 在临时数据目录运行 `pnpm extract --wot-dir <已验证的上游目录> --library x --expect-version 2.5.0 --output <临时目录>/x.json`，核对三个样本与上游，再生成随包快照。

## 2. 共享数据解析与 CLI 查询

- [x] 2.1 在 `src/data` 增加按组件库和版本的快照选择，覆盖 `latest`、次版本、精确版本、同版本号双库、缺失 X 快照和旧版索引。保留经典加载和别名。
- [x] 2.2 实现项目目录的库及版本识别，覆盖 npm 安装、依赖声明、根目录和 `src` 下的 `uni_modules`、版本优先级、双库及显式覆盖。
- [x] 2.3 为 `list`、`info`、`doc`、`demo`、`token`、`changelog` 接入 `--library`。验证经典输出契约，以及 X 查询的成功、空结果和失败输出。手动运行 `wot info Button --library x --version 2.5.0` 和 `wot info Button --version 2.4.0 --format json`。

## 3. 项目诊断与静态检查

- [x] 3.1 让 `doctor` 根据 `[dir]` 识别 X 并报告来源，覆盖 npm 与 `uni_modules` 安装、双库消歧和经典诊断回归。
- [x] 3.2 让 `usage` 和 `lint` 在 X 路径扫描 `.vue` 和 `.uvue`，应用 X 契约和既有目录排除。用同时含两种后缀的应用样本验证使用统计、未知标签、诊断位置和经典模式回归。

## 4. MCP 工具与提示词

- [x] 4.1 为 `wot_list`、`wot_info`、`wot_doc`、`wot_demo`、`wot_token`、`wot_changelog`、`wot_lint` 接入可选 `library` 并更新工具及提示词说明。
- [x] 4.2 以真实 MCP stdio 请求验证工具列表、默认经典查询、显式 X 查询、非法参数、资料缺失及 `wot_lint` 与 CLI 同目录同版本的结果一致。

## 5. 文档、打包与验收

- [x] 5.1 更新 `README.md` 的选库、版本、双库项目、MCP 调用、X 提取及静态检查边界，并验证官网文档生成。
- [x] 5.2 运行 `pnpm lint && pnpm typecheck && pnpm test && pnpm build` 和 `pnpm site:lint && pnpm site:build`，复核经典 CLI 和 MCP 既有用例。
- [x] 5.3 运行 `pnpm compress` 和 `npm pack --ignore-scripts --pack-destination <临时目录>`，检查两套数据和压缩体积。在仓库之外安装打包产物，禁用网络验证两套 CLI 查询和 MCP stdio 查询。

## 验证记录

- `@wot-ui/x` `2.5.0` npm 包的 750 个文件逐一与提交 `60c1c5b2a60df0bcd28a5c3496ebe876efa9c8a2` 比对一致，制品内容摘要与上游 `v2.5.0` 标签的 `Wot-X-SHA256` 一致。
- 从上游提取 103 个组件，重复提取无文件变化，版本不一致和缺少文档目录的请求均失败且保留已有数据。上游未提供 `2.5.0` 专属的 X 更新条目，指定该条目时返回空结果。
- `pnpm lint && pnpm typecheck && pnpm test && pnpm build` 与 `pnpm site:lint && pnpm site:build` 均通过。独立 PR 分支运行 389 项测试，包含 5 项 Wot UI X 集成测试。
- 使用 `node --import tsx scripts/compress.ts` 执行压缩并用 `npm pack --ignore-scripts` 核对内容。X 数据新增 774758 字节，包含默认和精确版本的 gzip 文件。用 `pnpm pack` 生成含已解析依赖声明的制品，安装到独立目录后禁用网络，两套库的 CLI 与 MCP 查询均通过。
- 每日同步在两个 npm 稳定版本各自变化时独立触发。已用本地工作流步骤覆盖仅经典版、仅 X、两者发布、版本未变、避免降级和手动经典引用六种情况，并用真实标签和 npm 制品验证摘要检查和篡改拒绝。
