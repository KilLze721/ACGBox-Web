# ACGBox-Web

This template should help get you started developing with Vue 3 in Vite.

## Recommended IDE Setup

[VS Code](https://code.visualstudio.com/) + [Vue (Official)](https://marketplace.visualstudio.com/items?itemName=Vue.volar) (and disable Vetur).

## Recommended Browser Setup

- Chromium-based browsers (Chrome, Edge, Brave, etc.):
  - [Vue.js devtools](https://chromewebstore.google.com/detail/vuejs-devtools/nhdogjmejiglipccpnnnanhbledajbpd)
  - [Turn on Custom Object Formatter in Chrome DevTools](http://bit.ly/object-formatters)
- Firefox:
  - [Vue.js devtools](https://addons.mozilla.org/en-US/firefox/addon/vue-js-devtools/)
  - [Turn on Custom Object Formatter in Firefox DevTools](https://fxdx.dev/firefox-devtools-custom-object-formatters/)

## Type Support for `.vue` Imports in TS

TypeScript cannot handle type information for `.vue` imports by default, so we replace the `tsc` CLI with `vue-tsc` for type checking. In editors, we need [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar) to make the TypeScript language service aware of `.vue` types.

## Customize configuration

See [Vite Configuration Reference](https://vite.dev/config/).

## Project Setup

```sh
npm install
```

公开目录和作品详情使用同源的 `/api/web/anime` 与 `/api/web/book`，浏览无需登录。Vite 开发地址为 `http://localhost:14175`，预览端口为 `4174`。两者默认将公开请求转发至 `http://localhost:8080`，并在转发时去掉 `/api`。需要使用其他本地或测试后端时，可在 `.env.local` 设置 `ACGBOX_API_TARGET`。

正式站点从 API 读取目录和详情，后端不可用时提供重试。带示例作品的 HTML 位于 `design/`，供设计参考。公开站在当前浏览器的同源页面恢复有效登录，超过服务端签发的有效期或主动退出后需要重新登录。

部署构建产物时，服务端需将目录路径 `/anime`、`/book`、详情路径 `/anime/<id>`、`/book/<id>` 和本人资料设置 `/settings/profile` 回退至 `index.html`，以支持直达与刷新。将 `/api/web/*` 转发至后端的 `/web/*`。

公开站滑块验证按需从 `public/tac` 加载天爱 Web SDK 1.5.6，与后端核心库同版本。静态包来自[官方 1.5.6 标签](https://github.com/dromara/tianai-captcha/tree/89c064a29abd76bf0b253adbe7f31e8baf965e84/tianai-captcha-web-sdk)，[许可证](public/tac/LICENSE)随包保留。重新打包时，在上游源码根目录应用 `git apply --unidiff-zero <路径>/tac-1.5.6.patch`，再进入 `tianai-captcha-web-sdk` 执行 `npm ci --ignore-scripts` 和 `npm run buildprod`，将 `dist/tac` 的静态资源复制到本项目的 `public/tac`。[本站适配补丁](third-party/tac-1.5.6.patch)

### Compile and Hot-Reload for Development

```sh
npm run dev
```

### Type-Check, Compile and Minify for Production

```sh
npm run build
```

## CI/CD 部署

GitHub Actions 的 `Web CI/CD` 在提交推送到 `main` 后安装锁定的依赖，执行类型检查和生产构建，检查通过才发布。针对 `main` 的 PR 只构建检查。也可以在 Actions 手动运行当前 `main`。

1. 确认宝塔的用户端站点已运行，根目录为 `/www/wwwroot/acgbox-web`，端口为 `8082`，`/anime` 直达返回首页，`/api/web/` 由 Nginx 转发。当前部署默认使用这些路径，其他环境可在服务器的 `/etc/acgbox/deploy.env` 设置 `WEB_ROOT`、`WEB_HOST` 和 `WEB_CHECK_URL`。
2. 由服务器管理员执行更新后的后端仓库 `deploy/setup.sh`，安装支持 `web` 的发布命令及独立上传目录。执行前等已有发布结束。脚本保留服务器已有的 `/etc/acgbox/deploy.env`。
3. 在 **ACGBox-Web** 仓库的 **Settings → Secrets and variables → Actions** 添加 `DEPLOY_HOST`、`DEPLOY_USER`、`DEPLOY_SSH_KEY`、`DEPLOY_KNOWN_HOSTS`，SSH 使用非默认端口时再加 `DEPLOY_PORT`。可沿用已配置的 `acgbox-deploy` SSH 凭据和经验证的主机公钥。凭据只填入 GitHub Secrets。
4. 推送 `main` 后在 Actions 查看 `Web CI/CD`，并打开线上 `/anime` 验证列表和刷新。发布记录存放于服务器的 `/opt/acgbox/releases/web`。发布探测比较站点返回的 `/anime` 页面与新构建的首页，探测失败会恢复旧页面。
