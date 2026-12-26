# Kun Min Aldhaakirin (كن من الذاكرين)

One vocabulary for the Adhkar app, shared by every spec, tool, and conversation. When a word here is used, it means exactly this, and the words listed under _Avoid_ are not used for that meaning.

## Remembrances and their sources

**Dhikr**:
One remembrance: the Arabic text a person says or remembers, with its translation, transliteration, and how many times to repeat it.
_Avoid_: Azkar, Zikr, item, entry

**Adhkar**:
The plural of Dhikr.
_Avoid_: Azkar (old spelling, used only in v1 code), azkar list

**Virtue**:
What is reported about the reward or benefit of saying a Dhikr. It is optional: many Adhkar have none.
_Avoid_: Bless, blessing, benefit

**Citation**:
The source of a Dhikr: who narrated it, which book it comes from, its hadith number, and its Grade. It stays empty until verified data is loaded, and it is never guessed.
_Avoid_: Reference, source info, attribution

**Grade**:
The authenticity rating of a hadith, such as Sahih or Hasan, given in Arabic and English.
_Avoid_: Rating, ranking, classification

**Narrator**:
The person named in a Citation as the one who reported the hadith, given in Arabic and English. Only this one name is kept, not the full chain of narrators.
_Avoid_: Reporter, chain, isnad

**Source book**:
The hadith collection a Citation points to, such as Sahih al-Bukhari, named in Arabic and English.
_Avoid_: Reference, collection, book source

**Hadith number**:
The number of the hadith inside its Source book, kept exactly as the book gives it. It is not the Hisn number.
_Avoid_: Reference number, entry number

**Source link**:
A secure web address where the cited hadith can be read in its Source book. It is part of the Citation.
_Avoid_: Reference URL, external link

**Hisn number**:
The number of a Dhikr's entry in the book Hisn al-Muslim. It is not the hadith number, which belongs to the Citation.
_Avoid_: Entry id, reference number

**Corpus**:
The curated, source-verified collection of Hisn al-Muslim Adhkar, Virtues, Citations, Categories, and Situation tags loaded into the app.
_Avoid_: Seed data, dataset, fixture

## Grouping

**Category**:
A named group of Adhkar with an Arabic and an English title. Every Category is either a Daily-routine category or a Situational category.
_Avoid_: Type, timing, tab, chapter

**Daily-routine category**:
One of the four Categories a person reads regularly: Morning, Evening, Prayer, Sleeping.
_Avoid_: Daily tab, routine, timing

**Situational category**:
A Category for a life situation, such as travel, illness, or anxiety. Added in v2.
_Avoid_: Topic, theme, situation page

**Situation tag**:
A short label on a single Dhikr naming a life situation it fits, used by Search. A Situation tag is not a Category.
_Avoid_: Tag, keyword, topic

**Category membership**:
The link that places one Dhikr in one Category at a fixed position. A Dhikr that fits several Categories has one membership in each.
_Avoid_: Link, pivot row, adhkar_types entry

**Chapters directory**:
The browseable index of all Categories in the Corpus, separated into Daily-routine categories and Situational categories, where each entry links to its Adhkar list.
_Avoid_: Category list, menu, index page

## Finding

**Search query**:
The text a person types to find Adhkar, in Arabic or English.
_Avoid_: Prompt, term, keyword

**Search result**:
A Dhikr returned for a Search query, together with its Categories and its place in the ranking.
_Avoid_: Hit, match, item

**Hybrid search**:
Search that ranks Adhkar by both word matching and meaning matching. Until meaning data exists, it runs on word matching alone.
_Avoid_: Semantic search, vector search, AI search

**Meaning vector**:
The numeric representation of a Dhikr's bilingual text, Categories, and Situation tags used by Hybrid search for meaning matching.
_Avoid_: Vector, embedding vector, AI vector

## Loading the Corpus

**Pipeline run**:
One operator-started execution of a Corpus workflow: validation, seeding, meaning-vector generation, or verification. It ends with a structured summary and never shows secrets.
_Avoid_: Script run, job, batch

## Dhikr Finder

**Dhikr Finder**:
The feature that reads a person's Situation description and suggests fitting Adhkar from the Corpus, each with a short Reason.
_Avoid_: AI search, chatbot, assistant

**Situation description**:
The free text a person writes to the Dhikr Finder about their situation or need, in Arabic, English, Egyptian Arabic, or Franco-Arabic.
_Avoid_: Prompt, chat message, question

**Candidate set**:
The Adhkar that Hybrid search returns for one Situation description. They are the only Adhkar the Dhikr Finder may suggest for that description.
_Avoid_: Context, retrieved documents, pool

**Suggestion**:
One Dhikr from the Candidate set that the Dhikr Finder recommends, with its place in the order and, when available, a Reason.
_Avoid_: Recommendation, answer, hit, pick

**Reason**:
A short sentence telling the person why a Suggestion fits their situation. It never quotes scripture, promises a reward, or gives a religious ruling.
_Avoid_: Explanation, rationale, justification

**Grounding**:
The rule that every Suggestion is a Dhikr from its Candidate set and that everything shown about it comes from the Corpus, never from generated text.
_Avoid_: Hallucination check, fact check

**Out-of-scope request**:
A Situation description that asks for something other than Adhkar: a religious ruling (fatwa), a fiqh judgment, general conversation, or an attempt to change how the Dhikr Finder behaves. The Dhikr Finder declines it and suggests nothing.
_Avoid_: Bad query, invalid prompt, jailbreak

**Keyword fallback**:
The reduced way the Dhikr Finder answers when meaning matching or Reason writing is unavailable. It returns word-matching Search results with no Reasons and says openly that it did so.
_Avoid_: Offline mode, backup search, degraded AI

**Franco-Arabic**:
Arabic written with Latin letters and digits, such as "3ayez" for عايز.
_Avoid_: Arabizi, Franco, Arabish

**Quick-situation chip**:
A one-tap preset Situation description on the Dhikr Finder for a common life moment (such as anxiety, travel, anger, sleep, or illness) that runs a search without typing.
_Avoid_: Filter pill, preset tag, suggestion button

## Quality and release

**Eval case**:
A curated Situation description paired with its query category, expected scope decision, expected reply register, and acceptable Corpus Adhkar or Categories used to grade the Dhikr Finder.
_Avoid_: Test prompt, benchmark row, fixture

**Eval run**:
One execution of the Eval cases against the Dhikr Finder—either in deterministic offline mode for automated checks or in live provider mode before a release—producing grounding, retrieval, and refusal metrics.
_Avoid_: Benchmark run, AI test, smoke check

**Release gate**:
The ordered set of automated checks and live deployment verifications that must all pass on the release candidate before promoting v2 to main and tagging a release.
_Avoid_: Launch checklist, deploy gate, QA sign-off
