#!/usr/bin/env python3
"""Search local curriculum PDFs for pages containing a requested figure/topic.

Input is a JSON file passed with --input. Output is a single JSON object on
stdout. The Node server uses the returned candidate pages with a vision model
to locate and crop the actual figure.
"""

import argparse
import json
import os
import re
import sys
import unicodedata

import pymupdf

try:
    pymupdf.TOOLS.mupdf_display_errors(False)
except Exception:
    pass


def normalize_arabic(value):
    text = unicodedata.normalize("NFKC", value or "")
    text = re.sub(r"[\u064B-\u065F\u0670\u0640]", "", text)
    text = text.translate(str.maketrans({
        "أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي"
    }))
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip().lower()


STOP_WORDS = {
    normalize_arabic(word) for word in [
        "في", "من", "على", "إلى", "عن", "مع", "هذا", "هذه", "ذلك", "تلك",
        "التي", "الذي", "الذين", "ما", "ماذا", "هل", "أي", "أيها", "أين",
        "كيف", "لماذا", "متى", "ثم", "أو", "و", "إن", "أن", "كان", "كانت",
        "يكون", "تكون", "هو", "هي", "هم", "هن", "نحن", "أنا", "أنت",
        "بين", "حول", "خلال", "بعد", "قبل", "عند", "كما", "حيث", "لكن",
        "كل", "بعض", "غير", "حتى", "قد", "لا", "لم", "لن", "ليس", "ليست",
        "الشكل", "الصورة", "الرسم", "التالية", "التالي", "التالي:", "أمام",
        "أثناء", "من أجل", "بواسطة", "مثل"
    ]
}


def search_tokens(value):
    normalized = normalize_arabic(value)
    return [token for token in normalized.split() if len(token) >= 2 and token not in STOP_WORDS]


def score_page(page_text, terms):
    page_norm = normalize_arabic(page_text)
    if not page_norm:
        return 0.0
    page_tokens = set(page_norm.split())
    score = 0.0
    for term in terms:
        text = str(term.get("text") or "").strip()
        if not text:
            continue
        weight = float(term.get("weight") or 1)
        normalized = normalize_arabic(text)
        tokens = search_tokens(text)
        if not normalized:
            continue
        if len(tokens) >= 2 and normalized in page_norm:
            score += 1000.0 * weight
        if tokens:
            matched = sum(1 for token in set(tokens) if token in page_tokens)
            if matched == len(set(tokens)):
                score += 300.0 * weight
            elif matched:
                score += 20.0 * weight * (matched / len(set(tokens)))
        elif len(normalized) >= 4 and normalized in page_norm:
            score += 500.0 * weight
    return score


def candidate_page(doc, book, page_number, score, out_dir, index, scale):
    page = doc[page_number - 1]
    try:
        label = page.get_label()
    except Exception:
        label = ""
    if not label:
        label = str(page_number)
    pixmap = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
    filename = "page-%02d.png" % index
    image_path = os.path.join(out_dir, filename)
    pixmap.save(image_path)
    return {
        "bookTitle": book.get("title") or os.path.basename(book.get("path") or ""),
        "bookPath": book.get("path") or "",
        "pageNumber": page_number,
        "pageLabel": label,
        "score": round(score, 2),
        "pageImage": image_path,
        "textPreview": re.sub(r"\s+", " ", page.get_text("text") or "").strip()[:180],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    args = parser.parse_args()

    try:
        with open(args.input, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": "تعذر قراءة مدخلات البحث: " + str(exc)}, ensure_ascii=True))
        return 0

    books = payload.get("books") or []
    terms = payload.get("terms") or []
    out_dir = payload.get("outDir") or ""
    max_pages = int(payload.get("maxPages") or 2)
    scale = float(payload.get("pageScale") or 1.6)

    os.makedirs(out_dir, exist_ok=True)
    candidates = []
    errors = []

    for book in books:
        book_path = book.get("path")
        if not book_path or not os.path.exists(book_path):
            errors.append("الكتاب غير موجود: " + str(book_path))
            continue
        try:
            doc = pymupdf.open(book_path)
        except Exception as exc:
            errors.append("تعذر فتح الكتاب: " + str(exc))
            continue
        try:
            for page_index in range(doc.page_count):
                try:
                    page_text = doc[page_index].get_text("text") or ""
                except Exception:
                    continue
                score = score_page(page_text, terms)
                if score > 0:
                    candidates.append((score, book, page_index + 1))
        finally:
            doc.close()

    candidates.sort(key=lambda item: (item[0], -item[2]), reverse=True)

    # Keep the strongest pages overall, one slot per page.
    output = []
    used = set()
    for score, book, page_number in candidates:
        key = (book.get("path"), page_number)
        if key in used:
            continue
        used.add(key)
        output.append((score, book, page_number))
        if len(output) >= max_pages:
            break

    rendered = []
    try:
        for index, (score, book, page_number) in enumerate(output, start=1):
            try:
                doc = pymupdf.open(book.get("path"))
                rendered.append(candidate_page(doc, book, page_number, score, out_dir, index, scale))
                doc.close()
            except Exception as exc:
                errors.append("تعذر استخراج الصفحة: " + str(exc))
    except Exception as exc:
        errors.append(str(exc))

    print(json.dumps({
        "ok": True,
        "candidates": rendered,
        "errors": errors[:10],
    }, ensure_ascii=True))


if __name__ == "__main__":
    sys.exit(main())
