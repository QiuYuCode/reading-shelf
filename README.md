# 岁月回响

Netlify 上的在线阅览页。站点首页显示主书的封面，阅读器支持 PDF 和 EPUB。Netlify Functions 负责把阅读和下载事件写入 Netlify Blobs。

## 本地预览

需要 Node.js 22.12 或更新版本。

```sh
npm ci
npm run dev
```

本地联调计数接口可运行 `npx netlify-cli dev`。

## 导入书籍

使用 Python 环境安装 `PyMuPDF` 和 `Pillow`。扫描版 PDF 如需 OCR，可在 Python 3.12 环境额外安装 `rapidocr-onnxruntime`。

```sh
python tools/import-book.py /path/to/book.pdf --id book-one --title '书名'
python tools/import-book.py /path/to/book.epub --id book-two
```

- 可选 `--subtitle`、`--author`。PDF 会生成封面、高清分页面、缩略图和文字索引。`--ocr` 补充识别缺少有效文字的页面。`--toc` 可以指定目录 JSON，条目包含 `title`、从 1 开始的 `page` 和可选的 `depth`。
- `--high-resolution` 生成常规阅读用的轻量 WebP 和最长边约 3440 像素的无损 WebP。翻页优先加载轻量图，放大时加载无损图。
- 大体积 PDF 可将原件作为 GitHub Release 附件，再用 `--download-url` 指定公开直链。阅读时加载当前页图片，点击下载才请求原件。
- `src/book-config.js` 指定首页主书。书籍标识应保持固定，以保留原有链接和统计数据。

## 发布

推送到 GitHub 的 `main` 分支后，Netlify 会自动构建并发布。书籍的页面图片和目录数据随源码提交，统计数据保存在 Netlify Blobs。
