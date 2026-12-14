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

**Hisn number**:
The number of a Dhikr's entry in the book Hisn al-Muslim. It is not the hadith number, which belongs to the Citation.
_Avoid_: Entry id, reference number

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
