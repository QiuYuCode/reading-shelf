import argparse
import json
import posixpath
import re
import shutil
import tempfile
import unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

import pymupdf
from PIL import Image


BOOKS = Path(__file__).resolve().parents[1] / "public" / "books"
PDF = None
OUTPUT = None
OCR_ENABLED = False
OCR_ENGINE = None


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def init_pdf(source, destination, enable_ocr):
    global PDF, OUTPUT, OCR_ENABLED
    PDF = pymupdf.open(source)
    OUTPUT = destination
    OCR_ENABLED = enable_ocr


def clean_text(text):
    text = unicodedata.normalize("NFKC", text)
    text = text.translate(str.maketrans("⺠⻓⻢⻩⻰⻘⻦⻙⻆戶", "民长马黄龙青鸟韦角户"))
    text = re.sub(r"\s+", " ", text).strip()
    return re.sub(r"(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])", "", text)


def render_page(index):
    global OCR_ENGINE
    page = PDF[index]
    scale = min(3.4, 1480 / page.rect.width, 2200 / page.rect.height)
    pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
    image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
    name = f"{index + 1:04}.webp"
    image.save(OUTPUT / "pages" / name, "WEBP", quality=82, method=4)
    text = clean_text(page.get_text(sort=True))
    ocr_used = False
    if OCR_ENABLED and len(text) < 110:
        if OCR_ENGINE is None:
            from rapidocr_onnxruntime import RapidOCR

            OCR_ENGINE = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)
        rows, _ = OCR_ENGINE(pixmap.tobytes("png"), use_cls=False)
        if rows:
            recognized = clean_text("\n".join(row[1] for row in rows))
            if len(recognized) > len(text):
                text = recognized
                ocr_used = True
    if index == 0:
        cover = image.copy()
        cover.thumbnail((540, 760), Image.Resampling.LANCZOS)
        cover.save(OUTPUT / "cover.webp", "WEBP", quality=88, method=4)
    image.thumbnail((150, 210), Image.Resampling.LANCZOS)
    image.save(OUTPUT / "thumbs" / name, "WEBP", quality=68, method=3)
    return text, ocr_used


def prepare_pdf(args, destination):
    (destination / "pages").mkdir()
    (destination / "thumbs").mkdir()
    with pymupdf.open(args.file) as pdf:
        count = len(pdf)
        if pdf.needs_pass or not count:
            raise ValueError("PDF 为空或需要密码")
        title = args.title or pdf.metadata.get("title")
        author = args.author or pdf.metadata.get("author")
        outline = [
            {"title": label, "page": number, "depth": level - 1}
            for level, label, number in pdf.get_toc()
            if 1 <= number <= count
        ]
    if not title:
        title = args.file.stem
    index = []
    used_ocr = False
    with ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=init_pdf,
        initargs=(args.file, destination, args.ocr),
    ) as pool:
        for number, (text, ocr_used) in enumerate(pool.map(render_page, range(count), chunksize=3), 1):
            index.append(text)
            used_ocr |= ocr_used
            if number % 50 == 0 or number == count:
                print(f"PDF {number}/{count}", flush=True)
    write_json(destination / "search.json", index)
    if args.toc:
        outline = json.loads(args.toc.read_text(encoding="utf-8"))
    for entry in outline:
        if not isinstance(entry.get("page"), int) or not 1 <= entry["page"] <= count:
            raise ValueError(f"目录页码无效：{entry}")
    if not outline:
        outline = [{"title": "封面", "page": 1}]
    return {"title": title, "author": author, "pages": count, "toc": outline, "ocr": used_ocr}


def prepare_epub(args, destination):
    container_ns = {"container": "urn:oasis:names:tc:opendocument:xmlns:container"}
    package_ns = {"opf": "http://www.idpf.org/2007/opf", "dc": "http://purl.org/dc/elements/1.1/"}
    cover = False
    with ZipFile(args.file) as archive:
        container = ElementTree.fromstring(archive.read("META-INF/container.xml"))
        rootfile = container.find(".//container:rootfile", container_ns).attrib["full-path"]
        package = ElementTree.fromstring(archive.read(rootfile))
        title = args.title or package.findtext(".//dc:title", namespaces=package_ns) or args.file.stem
        author = args.author or package.findtext(".//dc:creator", namespaces=package_ns) or ""
        cover_id = package.find(".//opf:meta[@name='cover']", package_ns)
        for item in package.findall(".//opf:manifest/opf:item", package_ns):
            if "cover-image" in item.get("properties", "").split() or (
                cover_id is not None and item.get("id") == cover_id.get("content")
            ):
                target = posixpath.normpath(posixpath.join(posixpath.dirname(rootfile), item.attrib["href"]))
                try:
                    with archive.open(target) as source, Image.open(source) as image:
                        image.thumbnail((540, 760), Image.Resampling.LANCZOS)
                        image.convert("RGB").save(destination / "cover.webp", "WEBP", quality=88)
                        cover = True
                except (KeyError, OSError):
                    pass
                break
    shutil.copyfile(args.file, destination / "original.epub")
    return {"title": title, "author": author, "cover": cover}


def main():
    parser = argparse.ArgumentParser(description="将 PDF 或 EPUB 加入书架")
    parser.add_argument("file", type=Path)
    parser.add_argument("--id", required=True, help="书籍固定标识，使用小写字母、数字和连字符")
    parser.add_argument("--title")
    parser.add_argument("--subtitle", default="")
    parser.add_argument("--author", default="")
    parser.add_argument("--download-url", help="外部原件直链，PDF 使用")
    parser.add_argument("--toc", type=Path, help="自定义 PDF 目录 JSON")
    parser.add_argument("--ocr", action="store_true", help="补充识别没有文本层的页面")
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    extension = args.file.suffix.lower().lstrip(".")
    if extension not in ("pdf", "epub") or not args.file.is_file():
        parser.error("请提供本地 PDF 或 EPUB 文件")
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", args.id):
        parser.error("--id 只能使用小写字母、数字和连字符")
    if args.download_url and (extension != "pdf" or not args.download_url.startswith("https://")):
        parser.error("--download-url 必须是 PDF 原件的 HTTPS 链接")
    if args.workers < 1:
        parser.error("--workers 必须大于零")

    BOOKS.mkdir(parents=True, exist_ok=True)
    catalog_path = BOOKS / "catalog.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8")) if catalog_path.exists() else []
    with tempfile.TemporaryDirectory(prefix=".import-", dir=BOOKS) as temporary:
        generated = Path(temporary)
        if extension == "pdf":
            metadata = prepare_pdf(args, generated)
            if not args.download_url:
                shutil.copyfile(args.file, generated / "original.pdf")
        else:
            metadata = prepare_epub(args, generated)
        book = {
            "id": args.id,
            "format": extension,
            "subtitle": args.subtitle,
            "cover": True,
            "downloadUrl": args.download_url or f"books/{args.id}/original.{extension}",
            "bytes": args.file.stat().st_size,
            **metadata,
        }
        shutil.copytree(generated, BOOKS / args.id, dirs_exist_ok=True)
        updated = [entry if entry["id"] != args.id else book for entry in catalog]
        if not any(entry["id"] == args.id for entry in updated):
            updated.append(book)
        pending = generated / "catalog.json"
        write_json(pending, updated)
        pending.replace(catalog_path)
    print(f"已导入 {book['title']} · {extension.upper()}")


if __name__ == "__main__":
    main()
