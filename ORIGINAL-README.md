# 离线英译中翻译工具（样品）

Mozilla Bergamot 离线翻译引擎（Firefox Translations 同款，WASM 版）+ 官方英→中（简体）模型。
全部文件都在本地，页面不引用任何在线资源，可完全离线运行。

## 怎么打开

1. **推荐（Windows）**：双击 `start-chrome.bat`。它会用 `--allow-file-access-from-files`
   参数启动 Chrome/Edge 打开 `index.html`。
   原因：Chrome/Edge 默认禁止 `file://` 页面用 fetch/XHR 读取本地文件（引擎和模型
   一共约 57 MB，靠本地读取加载），不带这个参数双击 `index.html` 会卡在加载失败。
2. **Firefox**：可直接双击 `index.html`（Firefox 对同目录本地文件的读取限制较宽松）。
3. **备选**：有 Python 时运行 `python server.py`，浏览器打开 http://localhost:8765 。

使用：页面加载完显示 "ready (offline)" 后，输入英文，点「翻译」。

## 文件与来源（全部为 Mozilla 官方来源，已逐个校验 SHA-256）

| 文件 | 大小（字节） | 来源 |
|---|---|---|
| engine/bergamot-translator.wasm | 4,960,506 | Remote Settings 集合 `translations-wasm` v3.0 附件（firefox-settings-attachments.cdn.mozilla.net），SHA-256 与记录及 Firefox 162 内嵌清单一致 |
| engine/bergamot-translator.js | 99,827 | mozilla-central `toolkit/components/translations/bergamot-translator/bergamot-translator.js`（经 gecko-dev 镜像取同版文件） |
| model/model.enzh.intgemm.alphas.bin | 43,849,787 | Remote Settings 集合 `translations-models-v2`，en→zh-Hans v3.0「base-memory」模型附件（zst 解压后，哈希与记录 decompressedHash 一致） |
| model/lex.50.50.enzh.s2t.bin | 6,506,248 | 同上，lexicon |
| model/srcvocab.enzh.spm | 806,952 | 同上，源语言词表 |
| model/trgvocab.enzh.spm | 772,004 | 同上，目标语言词表 |

注：GitHub 上的 mozilla/firefox-translations-models 仓库里同名模型只剩 Git LFS 指针，
其 LFS 对象已被 Mozilla 下线（接口返回 410），所以模型改走 Firefox 实际使用的
Remote Settings 官方分发通道——这也是现行 Firefox 下载模型的同一来源。

## 已知质量特点（实测）

通用句子大意准确；工厂/声学测试领域的词会按日常义直译，例如
temple mic 会译成「寺庙麦克风」、noise floor 译成「噪音地板」、yield 译成「收益率」。
看界面、SOP 大意够用，专业词需人工对照。
