# Wot UI X 支持规格

## Purpose

让开发者和 Agent 通过 Open Wot 离线查询与目标组件库及版本一致的组件知识，并在对 uni-app x 项目做静态检查时识别其依赖、页面和组件用法。

## Requirements

### Requirement: 按组件库提供离线知识

Open Wot SHALL 随 npm 包提供经典 Wot UI 和 Wot UI X 各自的离线快照。X 首批支持 `2.5.0`，并按目标版本提供可核实的组件列表、属性、事件、插槽、文档、示例、主题令牌与可用的更新记录。

#### Scenario: 两个组件库使用相同版本号

- **GIVEN** 两套数据都存在 `2.5.0` 快照，且同一个 `wd-*` 标签在两套库中具有不同契约
- **WHEN** 分别按 `ui` 和 `x` 查询该版本的组件
- **THEN** 查询各自返回对应快照中的组件契约

#### Scenario: 发布包可离线查询

- **GIVEN** 测试环境已安装打包后的 CLI 且运行时无法联网
- **WHEN** 查询 `x` 的组件 API、文档、示例或主题令牌
- **THEN** 从随包快照返回与对应 X 版上游资料一致的内容

#### Scenario: 上游缺少某项资料

- **GIVEN** 目标 X 版的组件缺少可证实的主题令牌或示例，或更新记录中没有指定版本的条目
- **WHEN** 查询该项资料
- **THEN** 按现有空结果或未找到的格式响应，结果仅来源于该组件库

### Requirement: CLI 按项目和参数选择组件库

CLI SHALL 为组件查询、`doctor`、`usage` 和 `lint` 提供 `--library <ui|x>`。显式参数优先。组件查询在当前目录识别项目，带 `[dir]` 的检查在指定项目目录识别项目。版本参数只解析已选定组件库的快照。

#### Scenario: 自动识别 X 项目

- **GIVEN** 项目仅安装或声明了 `@wot-ui/x`，或在根目录或 `src` 的 `uni_modules/wot-ui-x` 中提供有效清单
- **WHEN** 执行 `wot info Button`
- **THEN** 从 X 数据中查询，优先使用实际安装版本，其次使用依赖声明可解析的离线版本

#### Scenario: 双库项目明确指定查询目标

- **GIVEN** 项目同时被识别为使用经典库和 X 库
- **WHEN** 执行 `wot info Button` 或 `wot info Button --version 2.5.0`
- **THEN** 命令以非零状态退出，并提示通过 `--library ui` 或 `--library x` 指明组件库

#### Scenario: 显式选库和版本优先

- **GIVEN** 双库项目实际安装的 X 版本和请求版本不同，两个 X 版本均已收录
- **WHEN** 执行 `wot info Button --library x --version 2.5.0`
- **THEN** 查询 X 的 `2.5.0` 快照

#### Scenario: X 版本缺失

- **GIVEN** X 离线数据未包含项目实际安装或用户指定的精确版本
- **WHEN** 查询该版本
- **THEN** CLI 以非零状态退出，按选定输出格式返回包含组件库和版本的错误

#### Scenario: 经典查询保持兼容

- **GIVEN** 经典项目或未识别到任何组件库的目录
- **WHEN** 按既有方式执行经典组件查询
- **THEN** 保留经典版本解析规则、文本和结构化输出，并继续接受 `v2` 等既有别名

### Requirement: MCP 工具接受可选组件库参数

MCP SHALL 在 `wot_list`、`wot_info`、`wot_doc`、`wot_demo`、`wot_token`、`wot_changelog` 和 `wot_lint` 上提供可选的 `library`，值为 `ui` 或 `x`。省略时使用经典库。现有工具名、必填参数和响应结构保持兼容。

#### Scenario: 显式查询 X

- **WHEN** Agent 调用 `wot_info` 并传入 `component: Button`、`library: x`、`version: 2.5.0`
- **THEN** 工具按既有结构返回 X 快照的 Button 信息

#### Scenario: 现有 Agent 调用继续工作

- **GIVEN** MCP 进程的工作目录是 uni-app x 项目
- **WHEN** Agent 调用 `wot_info` 且省略 `library`
- **THEN** 工具返回经典库默认快照中的同名组件

#### Scenario: MCP 请求无效的组件库或版本

- **WHEN** Agent 传入 `library` 枚举以外的值，或选定组件库中缺少所请求的版本
- **THEN** 工具返回明确的参数校验或离线版本错误

### Requirement: 检查 uni-app x 项目的组件使用

CLI `doctor` SHALL 识别项目中的 X 库安装并报告来源。选用 X 库时，CLI `usage`、`lint` 和 MCP `wot_lint` SHALL 检查应用的 `.uvue` 和 `.vue` 文件。检查基于可静态解析的组件引用与 X 版 API，继续遵守已排除目录的扫描边界。

#### Scenario: 检查指定目录的 X 项目

- **GIVEN** 当前目录在项目之外，目标目录包含 X 库清单、引用 `wd-button` 的 `.uvue` 页面和 `.vue` 业务组件
- **WHEN** 对目标目录执行 `wot doctor` 和 `wot usage`
- **THEN** `doctor` 报告 X 库来源，`usage` 统计页面和组件中的使用情况

#### Scenario: 使用 X 版契约静态检查

- **GIVEN** 目标项目包含只有 X 支持的已知组件用法，以及未收录的 `wd-*` 标签
- **WHEN** 用 `wot lint --library x` 和 `wot_lint` 的 `library: x` 检查同一目录与版本
- **THEN** 两个入口识别有效的 X 用法并报告未收录标签，结果按相同规则定位到源码

#### Scenario: 经典检查保持扫描范围

- **GIVEN** 经典项目同时含有 `.vue` 和 `.uvue` 文件
- **WHEN** 以经典库执行 `usage` 或 `lint`
- **THEN** 继续按已有规则扫描 `.vue` 并返回既有结构

### Requirement: 可追溯地更新 X 快照

数据维护流程 SHALL 使用明确的上游版本引用，核对 X 包清单的版本并记录来源。重复提取同一个引用 SHALL 得到相同的知识内容。X 快照和版本索引的更新 SHALL 保留已有经典数据。

#### Scenario: 重复提取已验证的 X 发行版

- **GIVEN** 同一个已验证的发行提交包含相应 X 文档和包清单
- **WHEN** 重复提取该提交
- **THEN** 组件与版本内容一致，已有经典快照保持一致，各库的 `latest` 独立解析

#### Scenario: 上游引用与请求版本不一致

- **GIVEN** 上游清单版本不同于请求的 X 版本，或所需的 X 文档目录缺失
- **WHEN** 提取 X 数据
- **THEN** 提取报错，原有快照、默认数据和版本索引均保持可读且内容一致

#### Scenario: 两个组件库独立发布

- **GIVEN** npm 只有其中一个组件库的稳定版本高于对应离线快照
- **WHEN** GitHub Actions 执行每日同步
- **THEN** 同步该库已发布的版本。X 数据从与 npm 制品摘要一致的标签提取
