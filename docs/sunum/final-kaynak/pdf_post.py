"""Finishes the reading-edition PDF that PowerPoint exported.

Usage: pdf_post.py reading.pptx exported.pdf final.pdf

Adds what PowerPoint leaves out: a bookmark per section and page (titles read from the deck),
document title, authors, subject and keywords, the document language, and viewer settings so
the file opens with its title in the window bar and the bookmark panel showing.
"""
import sys

import fitz  # PyMuPDF
from pptx import Presentation

SECTIONS = ["01  Problem and approach", "02  Architecture", "03  Product", "04  Results"]
SECTION_OF = [0, 0, 1, 1, 2, 2, 3, 3]
FALLBACK = {0: "Cover: KAPtan, final presentation"}


def page_titles(deck):
    out = []
    for i, slide in enumerate(Presentation(deck).slides):
        title = next((sh.text_frame.text.strip() for sh in slide.shapes
                      if sh.has_text_frame and (sh.name.startswith("!!ttl") or sh.name == "apT")), None)
        out.append(title or FALLBACK.get(i, f"Page {i + 1}"))
    return out


def main(deck, src, dst):
    titles = page_titles(deck)
    doc = fitz.open(src)
    assert doc.page_count == len(titles), (doc.page_count, len(titles))
    toc, last = [], None
    for i, title in enumerate(titles):
        section = SECTIONS[SECTION_OF[i]] if i < len(SECTION_OF) else "Appendix"
        if section != last:
            toc.append([1, section, i + 1])
            last = section
        toc.append([2, title, i + 1])
    doc.set_toc(toc)
    doc.set_metadata({
        "title": "KAPtan: final presentation (reading edition)",
        "author": "Ecem Tüysüz, Gizem Fatma Kılıç, Cem Özal, Emre Kurubaş",
        "subject": "Explainable decision support for KAP disclosures. SENG 429, Çankaya University, December 2026.",
        "keywords": "KAPtan, KAP, Borsa İstanbul, multi-agent, RAG, LangGraph, decision support, SENG 429",
        "creator": "Microsoft PowerPoint",
        "producer": doc.metadata.get("producer") or "",
    })
    cat = doc.pdf_catalog()
    doc.xref_set_key(cat, "Lang", "(en-US)")
    doc.xref_set_key(cat, "PageMode", "/UseOutlines")
    doc.xref_set_key(cat, "PageLayout", "/SinglePage")
    doc.xref_set_key(cat, "ViewerPreferences", "<</DisplayDocTitle true>>")
    doc.save(dst, garbage=3, deflate=True)
    check = fitz.open(dst)
    links = sum(1 for p in check for l in p.get_links() if l.get("uri"))
    tagged = "StructTreeRoot" in (check.xref_object(check.pdf_catalog()) or "")
    print(f"{check.page_count} pages, {len(check.get_toc())} bookmarks, {links} web links, tagged={tagged}, "
          f"page {check[0].rect.width / 72:.2f} x {check[0].rect.height / 72:.2f} in")


if __name__ == "__main__":
    main(*sys.argv[1:4])
