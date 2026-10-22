# 临时资料链接原生处理

2026-10-23，开发分支 `dev`。

支持 `https://safelink.chat/contact/<token>`（含 www）、`tg://contact?token=...`、`safelink://contact?token=...`。解析后调用 `contacts.importContactToken`，保存返回的用户，再打开原生资料界面；不会自动添加联系人。保留原有邀请链接与其他入口。令牌按不透明值传递，由服务端判断是否有效或过期。

协议依据：[资料链接规则](https://core.telegram.org/api/links#temporary-profile-links)、[导入接口与错误码](https://core.telegram.org/method/contacts.importContactToken)。服务端无效/过期统一返回 `IMPORT_TOKEN_INVALID`。

## 本端改动与验证

- 复用注册过的链接分发器和 Users manager，实际导入后通过现有缓存/镜像返回用户，再打开资料侧栏。无效链接在应用内提示；`new/contact` 创建联系人保持独立。
- 旧账号、旧 managers、过期并发请求及已被取代的导航回调不会打开侧栏。
- 定向脱敏已知结构化导入参数、导出 URL 与传输消息日志；不修改真正 API 对象。
- 六个聚焦 Vitest 文件共 **71 项通过**；12 个变更文件的 oxlint 通过（新增错误类型声明在完整 TypeScript 检查覆盖）。
- `pnpm run typecheck` 通过；`pnpm exec vite build` 通过（10.67s）；`node scripts/check-bundle-mangling.mjs dist` 检查 **331 chunks 通过**。

未运行不涉及本流程的全量弹窗、编辑器、登录界面无障碍套件。资料侧栏复用现有交互层；登录后的键盘、读屏、触屏和真实账号端到端尚未验证。当前没有扫码器 UI，未新增扫码器。

复现：`pnpm exec vitest run src/tests/nativeContactLinks.test.ts src/tests/contactTokenLogs.test.ts src/tests/wrapUrl.test.ts src/tests/webPageActionOnClick.test.ts src/tests/logsBuffer.test.ts src/tests/wrapRichTextElectronLinks.test.ts --maxWorkers=1`；随后运行上述类型检查、资源构建及产物检查。

## 发布状态

本批未部署服务端新资料链接 API，也未发布新的客户端安装包。当前已安装客户端不会因本地源码修改而自动更新。整体服务端重写与五端实机验收仍在进行。
