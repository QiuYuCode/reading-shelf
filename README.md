# 阅览室

静态电子书架，支持在线阅读和下载 PDF、EPUB。GitHub Pages 和 Netlify 发布同一套阅读页面，阅读量和下载次数由 Netlify Functions 记录，保存在 Netlify Blobs。

## 本地预览

需要 Node.js 22.12 或更新版本。

```sh
npm ci
npm run dev
```

本地联调计数接口可运行 `npx netlify-cli dev`。

## 添加书籍

使用 Python 环境安装 `PyMuPDF` 和 `Pillow`。扫描版 PDF 如需 OCR，可在 Python 3.12 环境额外安装 `rapidocr-onnxruntime`。

```sh
python tools/import-book.py /path/to/book.pdf --id book-one --title '书名'
python tools/import-book.py /path/to/book.epub --id book-two
```

- 可选 `--subtitle`、`--author`。PDF 会生成封面、高清分页面、缩略图和文字索引。`--ocr` 补充识别缺少有效文字的页面。`--toc` 可以指定目录 JSON，条目包含 `title`、从 1 开始的 `page` 和可选的 `depth`。
- 大体积 PDF 可将原件作为 GitHub Release 附件，再用 `--download-url` 指定公开直链。阅读时加载当前页图片，点击下载才请求原件。
- 新增书籍后将 `public/books` 中的目录与资源提交至 GitHub 的 `main` 分支。GitHub Pages 和 Netlify 从这个分支自动发布。书籍标识应保持固定，以保留原有链接和计数。

## 计数口径

成功打开阅读页在同一浏览器标签页会话内每本书计一次。下载统计记录站内下载按钮发起的次数。两处站点显示同一份计数。
