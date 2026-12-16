package com.flingocard.service;

import com.flingocard.config.AiProperties;
import java.util.Locale;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

@Component
@Profile("fake-ai")
public class FakeDraftProvider implements DraftProvider {
    private static final String LUNCH_THREE_CARDS_JSON = """
            {
              "drafts": [
                {
                  "term": "菜单",
                  "pronunciation": "càidān",
                  "meaning": "menu",
                  "exampleSentence": "请给我菜单。",
                  "exampleSentencePinyin": "Qǐng gěi wǒ càidān.",
                  "sentenceTranslation": "Please give me the menu.",
                  "notes": null
                },
                {
                  "term": "茶",
                  "pronunciation": "chá",
                  "meaning": "tea"
                },
                {
                  "term": "米饭",
                  "pronunciation": "mǐfàn",
                  "meaning": "cooked rice",
                  "exampleSentence": "我要一碗米饭。",
                  "exampleSentencePinyin": "Wǒ yào yī wǎn mǐfàn.",
                  "sentenceTranslation": "I would like a bowl of cooked rice.",
                  "notes": "Common staple food in China."
                }
              ]
            }""";

    private static final String SINGLE_STUDY_JSON = """
            {
              "drafts": [
                {
                  "term": "学习",
                  "pronunciation": "xuéxí",
                  "meaning": "to study",
                  "exampleSentence": "我每天学习中文。",
                  "exampleSentencePinyin": "Wǒ měitiān xuéxí Zhōngwén.",
                  "sentenceTranslation": "I study Chinese every day.",
                  "notes": "Also means 'to learn.'"
                }
              ]
            }""";

    private static final String MIXED_OPTIONAL_FIELDS_JSON = """
            {
              "drafts": [
                {
                  "term": "绿",
                  "pronunciation": "lǜ",
                  "meaning": "green",
                  "exampleSentence": "春天树叶是绿的。",
                  "exampleSentencePinyin": "Chūntiān shùyè shì lǜ de.",
                  "sentenceTranslation": "In spring, the tree leaves are green.",
                  "notes": "Requires the umlaut over u (ǜ)."
                },
                {
                  "term": "水",
                  "pronunciation": "shuǐ",
                  "meaning": "water"
                },
                {
                  "term": "面条",
                  "pronunciation": "miàntiáo",
                  "meaning": "noodles",
                  "exampleSentence": null,
                  "exampleSentencePinyin": "   ",
                  "sentenceTranslation": "\u3000",
                  "notes": null
                }
              ]
            }""";

    private static final String FIVE_CARDS_JSON = """
            {
              "drafts": [
                {
                  "term": "你好",
                  "pronunciation": "nǐ hǎo",
                  "meaning": "hello",
                  "exampleSentence": "老师，你好！",
                  "exampleSentencePinyin": "Lǎoshī, nǐ hǎo!",
                  "sentenceTranslation": "Hello, teacher!",
                  "notes": "Polite everyday greeting."
                },
                {
                  "term": "谢谢",
                  "pronunciation": "xièxie",
                  "meaning": "thank you",
                  "exampleSentence": "谢谢你的帮助。",
                  "exampleSentencePinyin": "Xièxie nǐ de bāngzhù.",
                  "sentenceTranslation": "Thank you for your help."
                },
                {
                  "term": "再见",
                  "pronunciation": "zàijiàn",
                  "meaning": "goodbye"
                },
                {
                  "term": "请",
                  "pronunciation": "qǐng",
                  "meaning": "please; to invite",
                  "exampleSentence": "请进。",
                  "exampleSentencePinyin": "Qǐng jìn.",
                  "sentenceTranslation": "Please come in."
                },
                {
                  "term": "对不起",
                  "pronunciation": "duìbuqǐ",
                  "meaning": "sorry",
                  "notes": "Used when apologizing."
                }
              ]
            }""";

    private static final String SIX_CARDS_JSON = """
            {
              "drafts": [
                {"term": "一", "pronunciation": "yī", "meaning": "one"},
                {"term": "二", "pronunciation": "èr", "meaning": "two"},
                {"term": "三", "pronunciation": "sān", "meaning": "three"},
                {"term": "四", "pronunciation": "sì", "meaning": "four"},
                {"term": "五", "pronunciation": "wǔ", "meaning": "five"},
                {"term": "六", "pronunciation": "liù", "meaning": "six"}
              ]
            }""";

    private static final String MARKUP_SAFE_TEXT_JSON = """
            {
              "drafts": [
                {
                  "term": "词",
                  "pronunciation": "cí",
                  "meaning": "<script>alert(1)</script> word",
                  "notes": "Plain <b>text</b> <em>only</em>."
                }
              ]
            }""";

    private final AiProperties properties;

    public FakeDraftProvider(AiProperties properties) {
        this.properties = properties;
    }

    @Override
    public boolean isConfigured() {
        return true;
    }

    @Override
    public String generateDraftsJson(String prompt) {
        String normalized = prompt == null ? "" : prompt.strip();
        String key = normalized.toLowerCase(Locale.ROOT);

        if (containsAny(key, "malformed", "invalid-json")) {
            return "{not valid json";
        }
        if (key.contains("missing-pinyin")) {
            return "{\"drafts\":[{\"term\":\"茶\",\"pronunciation\":\"  \",\"meaning\":\"tea\"}]}";
        }
        if (key.contains("extra-field")) {
            return "{\"drafts\":[{\"term\":\"茶\",\"pronunciation\":\"chá\",\"meaning\":\"tea\",\"id\":99}]}";
        }
        if (containsAny(key, "zero-drafts", "empty-drafts")) {
            return "{\"drafts\":[]}";
        }
        if (containsAny(key, "six-drafts", "too-many")) {
            return SIX_CARDS_JSON;
        }
        if (containsAny(key, "truncated", "refusal")) {
            throw AiException.invalidResponse();
        }
        if (key.contains("timeout")) {
            throw AiException.timeout();
        }
        if (containsAny(key, "rate-limit", "rate limit")) {
            throw AiException.rateLimited();
        }
        if (containsAny(key, "outage", "unavailable")) {
            throw AiException.unavailable();
        }

        if (key.contains("slow")) {
            sleepSlowDelay();
            return LUNCH_THREE_CARDS_JSON;
        }

        if (containsAny(key, "five-card", "five cards")) {
            return FIVE_CARDS_JSON;
        }
        if (containsAny(key, "mixed", "optional")) {
            return MIXED_OPTIONAL_FIELDS_JSON;
        }
        if (key.contains("markup")) {
            return MARKUP_SAFE_TEXT_JSON;
        }
        if (normalized.equals("学习") || key.contains("single")) {
            return SINGLE_STUDY_JSON;
        }
        return LUNCH_THREE_CARDS_JSON;
    }

    private void sleepSlowDelay() {
        long millis = properties.fake().slowDelay().toMillis();
        if (millis <= 0) {
            return;
        }
        try {
            Thread.sleep(millis);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw AiException.unavailable();
        }
    }

    private static boolean containsAny(String haystack, String... needles) {
        for (String needle : needles) {
            if (haystack.contains(needle)) {
                return true;
            }
        }
        return false;
    }
}
