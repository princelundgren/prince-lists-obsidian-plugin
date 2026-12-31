---
princelists: true
tags: [test, inherited-list]
---
Test list-level frontmatter tags, heading-level tags, inline tags, and nested tags. While frontmatter `tags:` are set, **No tag** matches nothing (remove list tags or check [[Multi-select and drag test]] for untagged items).

## Section A #section-a
- [ ] Inherits list and section-a only
- [ ] Also has inline tag #alpha
- [ ] Has nested tag #work/backend

## Section B #section-b #urgent
- [ ] Inherits list, section-b and urgent ⭐
- [ ] Has inline and nested tags #beta #work/frontend

## Untagged section

A text block with its own tag #text-only-tag (does not pass to items below).

- [ ] Inherits only list tags
- [ ] Inherits list tags and has inline tag #alpha
- [ ] Light the alpha and beta tags, check that items with either one show, then press All tags and check that only items with both show
- [ ] Light No tag and a tag, check that untagged items and that tag's items show, then light a second tag, press All tags and check that No tag goes out
