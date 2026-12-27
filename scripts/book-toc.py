#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""استخراج نطاق الفصل الدراسي من كتاب الطالب المختار (قائمة المحتويات)."""
import base64
import json
import os
import re
import sys
import unicodedata

import pymupdf

sys.stdout.reconfigure(encoding='utf-8')


def clean_text(value):
    text = unicodedata.normalize('NFKC', str(value or ''))
    text = re.sub(r'[\u064B-\u065F\u0670\u0640]', '', text)
    text = text.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا')
    text = text.replace('ى', 'ي').replace('ة', 'ه')
    text = re.sub(r'[\u200b-\u200f\u202a-\u202e\u2066-\u2069]', ' ', text)
    text = text.replace('\ufffd', ' ')
    text = ''.join(ch for ch in text if ch == '\n' or ch == '\t' or ord(ch) >= 32)
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n\s*\n+', '\n', text)
    return text.strip()


def compact(value):
    return re.sub(r'\s+', ' ', clean_text(value)).strip()


def extract(pdf_path):
    doc = pymupdf.open(pdf_path)
    toc_pages = []
    for index in range(min(25, len(doc))):
        raw = doc[index].get_text('text')
        norm = compact(raw)
        arabic_lessons = len(re.findall(r'الدرس', norm))
        arabic_units = len(re.findall(r'الوحده', norm))
        is_contents = (
            'المحتويات' in norm or
            'قائمه المحتويات' in norm or
            'contents' in norm.lower() or
            (index < 9 and arabic_lessons >= 3 and arabic_units >= 1)
        )
        if is_contents:
            toc_pages.append((index, raw))
    if toc_pages:
        texts = []
        for index, raw in toc_pages[:3]:
            texts.append(clean_text(raw))
        text = '\n\n'.join(texts)
        return {
            'book': os.path.basename(pdf_path),
            'mode': 'toc',
            'pages': [index + 1 for index, _ in toc_pages[:3]],
            'text': text[:9000]
        }

    # احتياطي للكتب التي لا تحتوي صفحة محتويات نصية: عناوين الوحدات والدروس.
    headings = []
    for index in range(min(80, len(doc))):
        raw = doc[index].get_text('text')
        for line in raw.splitlines():
            text = compact(line)
            if not text or len(text) > 110:
                continue
            if (re.search(r'(^|\s)الوحده\s+(\d+|الاولي|الثانيه|الثالثه|الرابعه|الخامسه|السادسه|السابعه|الثامنه|التاسعه|العاشره|الحاديه)', text) or
                    re.search(r'(^|\s)الدرس\s+(\d+|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)', text) or
                    re.search(r'(^|\s)(Unit|Lesson)\s+\d+', text, re.I)):
                headings.append(text)
                if len(headings) >= 60:
                    break
        if len(headings) >= 60:
            break
    images = []
    for index in range(2, min(6, len(doc))):
        try:
            pix = doc[index].get_pixmap(matrix=pymupdf.Matrix(1.25, 1.25), alpha=False)
            images.append({
                'page': index + 1,
                'mime': 'image/png',
                'data': base64.b64encode(pix.tobytes('png')).decode('ascii')
            })
        except Exception:
            pass
    return {
        'book': os.path.basename(pdf_path),
        'mode': 'headings' if headings else 'empty',
        'pages': [],
        'text': '\n'.join(headings)[:9000],
        'images': images
    }


if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'missing pdf path'}, ensure_ascii=False))
        sys.exit(2)
    print(json.dumps(extract(sys.argv[1]), ensure_ascii=False))
