import { upsertVocabEntry } from './db.js';

/**
 * Curated Goethe A1-B1 core German vocabulary with exact gender, plural/verb forms,
 * separable flags, collocations, and sample sentences.
 */
export const SEED_VOCAB = [
  // --- A1 Nouns ---
  { lemma: 'Haus', pos: 'N', gender: 'das', plural_or_forms: '-¨er', cefr_level: 'A1', freq_rank: 120, meaning_zh: '房子，家', collocations: ['nach Hause 回家', 'zu Hause 在家'], sample_sentences: [{ de: 'Wir gehen jetzt nach Hause.', zh: '我们现在回家。' }] },
  { lemma: 'Wohnung', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'A1', freq_rank: 350, meaning_zh: '公寓，住房', collocations: ['eine Wohnung suchen 找房', 'in eine Wohnung einziehen 搬进公寓'], sample_sentences: [{ de: 'Die Wohnung hat drei Zimmer.', zh: '这套公寓有三个房间。' }] },
  { lemma: 'Tisch', pos: 'N', gender: 'der', plural_or_forms: '-e', cefr_level: 'A1', freq_rank: 380, meaning_zh: '桌子', collocations: ['am Tisch sitzen 坐在桌旁', 'einen Tisch reservieren 预订餐桌'], sample_sentences: [{ de: 'Das Buch liegt auf dem Tisch.', zh: '书放在桌子上。' }] },
  { lemma: 'Buch', pos: 'N', gender: 'das', plural_or_forms: '-¨er', cefr_level: 'A1', freq_rank: 210, meaning_zh: '书', collocations: ['ein Buch lesen 读书', 'ein Buch ausleihen 借书'], sample_sentences: [{ de: 'Ich lese abends gern ein Buch.', zh: '我晚上喜欢看书。' }] },
  { lemma: 'Zeit', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'A1', freq_rank: 75, meaning_zh: '时间', collocations: ['Zeit haben 有时间', 'sich (D) Zeit nehmen 抽时间', 'rechtzeitig 及时'], sample_sentences: [{ de: 'Heute habe ich leider keine Zeit.', zh: '今天我可惜没有时间。' }] },
  { lemma: 'Freund', pos: 'N', gender: 'der', plural_or_forms: '-e', cefr_level: 'A1', freq_rank: 180, meaning_zh: '朋友，男朋友', collocations: ['mit einem Freund sprechen 和朋友说话', 'ein guter Freund 好朋友'], sample_sentences: [{ de: 'Mein Freund wohnt in Berlin.', zh: '我的朋友住在柏林。' }] },
  { lemma: 'Stadt', pos: 'N', gender: 'die', plural_or_forms: '-¨e', cefr_level: 'A1', freq_rank: 190, meaning_zh: '城市', collocations: ['in die Stadt fahren 进城', 'in der Stadtmitte 在市中心'], sample_sentences: [{ de: 'München ist eine schöne Stadt.', zh: '慕尼黑是一座美丽的城市。' }] },
  { lemma: 'Zug', pos: 'N', gender: 'der', plural_or_forms: '-¨e', cefr_level: 'A1', freq_rank: 420, meaning_zh: '火车', collocations: ['mit dem Zug fahren 乘火车', 'den Zug verpassen 错过火车'], sample_sentences: [{ de: 'Der Zug kommt um acht Uhr an.', zh: '火车八点到达。' }] },
  { lemma: 'Bahnhof', pos: 'N', gender: 'der', plural_or_forms: '-¨e', cefr_level: 'A1', freq_rank: 520, meaning_zh: '火车站', collocations: ['am Bahnhof 在火车站', 'zum Bahnhof gehen 去火车站'], sample_sentences: [{ de: 'Wir treffen uns vor dem Bahnhof.', zh: '我们在火车站前碰面。' }] },
  { lemma: 'Arbeit', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'A1', freq_rank: 140, meaning_zh: '工作', collocations: ['zur Arbeit gehen 去上班', 'bei der Arbeit 在工作时'], sample_sentences: [{ de: 'Die Arbeit macht mir viel Spaß.', zh: '这份工作让我很开心。' }] },
  { lemma: 'Geld', pos: 'N', gender: 'das', plural_or_forms: '(通常单数)', cefr_level: 'A1', freq_rank: 165, meaning_zh: '钱', collocations: ['Geld ausgeben 花钱', 'Geld sparen 存钱', 'mit Karte zahlen 刷卡支付'], sample_sentences: [{ de: 'Er spart Geld für eine Reise.', zh: '他正在为一次旅行存钱。' }] },
  { lemma: 'Wasser', pos: 'N', gender: 'das', plural_or_forms: '(通常单数)', cefr_level: 'A1', freq_rank: 240, meaning_zh: '水', collocations: ['ein Glas Wasser 一杯水', 'stilles Wasser 无气水'], sample_sentences: [{ de: 'Ich trinke morgens zuerst Wasser.', zh: '我早上先喝水。' }] },
  { lemma: 'Frage', pos: 'N', gender: 'die', plural_or_forms: '-n', cefr_level: 'A1', freq_rank: 155, meaning_zh: '问题，疑问', collocations: ['eine Frage stellen 提出问题', 'keine Frage 毫无疑问'], sample_sentences: [{ de: 'Darf ich eine Frage stellen?', zh: '我可以提一个问题吗？' }] },
  { lemma: 'Mädchen', pos: 'N', gender: 'das', plural_or_forms: '-', cefr_level: 'A1', freq_rank: 290, meaning_zh: '女孩', collocations: ['ein kleines Mädchen 一个小女孩'], sample_sentences: [{ de: 'Das Mädchen lernt schnell Deutsch.', zh: '这个女孩德语学得很快。' }] },

  // --- A2 Nouns ---
  { lemma: 'Miete', pos: 'N', gender: 'die', plural_or_forms: '-n', cefr_level: 'A2', freq_rank: 920, meaning_zh: '房租，租金', collocations: ['die Miete zahlen 付房租', 'hohe Miete 高昂房租'], sample_sentences: [{ de: 'Die Miete im Zentrum ist sehr hoch.', zh: '市中心的房租非常高。' }] },
  { lemma: 'Termin', pos: 'N', gender: 'der', plural_or_forms: '-e', cefr_level: 'A2', freq_rank: 610, meaning_zh: '预约，日程', collocations: ['einen Termin vereinbaren 预约时间', 'einen Termin absagen 取消预约'], sample_sentences: [{ de: 'Ich muss einen Termin beim Arzt machen.', zh: '我得预约看医生。' }] },
  { lemma: 'Erfolg', pos: 'N', gender: 'der', plural_or_forms: '-e', cefr_level: 'A2', freq_rank: 540, meaning_zh: '成功', collocations: ['Erfolg haben 获得成功', 'viel Erfolg 祝成功'], sample_sentences: [{ de: 'Mit Geduld hat man oft Erfolg.', zh: '有耐心往往会成功。' }] },
  { lemma: 'Erfahrung', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'A2', freq_rank: 480, meaning_zh: '经验，经历', collocations: ['Erfahrung sammeln 积累经验', 'aus Erfahrung lernen 从经验中学习'], sample_sentences: [{ de: 'Sie hat schon viel Erfahrung im Beruf.', zh: '她在职场上已经有丰富经验。' }] },
  { lemma: 'Gespräch', pos: 'N', gender: 'das', plural_or_forms: '-e', cefr_level: 'A2', freq_rank: 460, meaning_zh: '谈话，会谈', collocations: ['ein Gespräch führen 进行谈话', 'ins Gespräch kommen 聊起来'], sample_sentences: [{ de: 'Das Gespräch mit dem Chef lief gut.', zh: '和老板的谈话进行得很顺利。' }] },
  { lemma: 'Lösung', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'A2', freq_rank: 590, meaning_zh: '解决办法，答案', collocations: ['eine Lösung finden 找到办法', 'nach einer Lösung suchen 寻找方案'], sample_sentences: [{ de: 'Gemeinsam finden wir eine gute Lösung.', zh: '我们一起能找到好办法。' }] },
  { lemma: 'Wetter', pos: 'N', gender: 'das', plural_or_forms: '(通常单数)', cefr_level: 'A1', freq_rank: 620, meaning_zh: '天气', collocations: ['bei schönem Wetter 在好天气时'], sample_sentences: [{ de: 'Bei gutem Wetter gehen wir spazieren.', zh: '天气好时我们去散步。' }] },
  { lemma: 'Flasche', pos: 'N', gender: 'die', plural_or_forms: '-n', cefr_level: 'A2', freq_rank: 870, meaning_zh: '瓶子', collocations: ['eine Flasche Wasser 一瓶水', 'die Flasche zurückgeben 退还空瓶'], sample_sentences: [{ de: 'In Deutschland gibt es Pfand auf viele Flaschen.', zh: '在德国很多瓶子都有押金。' }] },
  { lemma: 'Krankenhaus', pos: 'N', gender: 'das', plural_or_forms: '-¨er', cefr_level: 'A2', freq_rank: 650, meaning_zh: '医院', collocations: ['im Krankenhaus arbeiten 在医院工作', 'ins Krankenhaus fahren 去医院'], sample_sentences: [{ de: 'Mein Bruder arbeitet im Krankenhaus.', zh: '我哥哥在医院工作。' }] },
  { lemma: 'Nachbar', pos: 'N', gender: 'der', plural_or_forms: '-n (弱变化)', cefr_level: 'A2', freq_rank: 780, meaning_zh: '邻居', collocations: ['mit dem Nachbarn sprechen 和邻居交谈'], sample_sentences: [{ de: 'Unser neuer Nachbar ist sehr hilfsbereit.', zh: '我们的新邻居非常乐于助人。' }] },
  { lemma: 'Gebäude', pos: 'N', gender: 'das', plural_or_forms: '-', cefr_level: 'A2', freq_rank: 710, meaning_zh: '建筑物，大楼', collocations: ['ein altes Gebäude 一栋老建筑'], sample_sentences: [{ de: 'Dieses Gebäude ist über hundert Jahre alt.', zh: '这栋建筑有一百多年历史了。' }] },
  { lemma: 'Alltag', pos: 'N', gender: 'der', plural_or_forms: '(通常单数)', cefr_level: 'A2', freq_rank: 890, meaning_zh: '日常生活', collocations: ['im Alltag 在日常生活中'], sample_sentences: [{ de: 'Kleine Pausen helfen im Alltag.', zh: '短暂休息有助于日常生活。' }] },

  // --- B1 Nouns ---
  { lemma: 'Umwelt', pos: 'N', gender: 'die', plural_or_forms: '(单数)', cefr_level: 'B1', freq_rank: 950, meaning_zh: '环境，自然环境', collocations: ['die Umwelt schützen 保护环境', 'umweltfreundlich 环保的'], sample_sentences: [{ de: 'Wir müssen mehr für die Umwelt tun.', zh: '我们必须为环境做更多事。' }] },
  { lemma: 'Entscheidung', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'B1', freq_rank: 680, meaning_zh: '决定', collocations: ['eine Entscheidung treffen 做出决定'], sample_sentences: [{ de: 'Diese Entscheidung war nicht leicht.', zh: '这个决定并不容易。' }] },
  { lemma: 'Vorteil', pos: 'N', gender: 'der', plural_or_forms: '-e', cefr_level: 'B1', freq_rank: 740, meaning_zh: '优点，优势', collocations: ['einen Vorteil haben 有优势', 'Vor- und Nachteile 优缺点'], sample_sentences: [{ de: 'Das Homeoffice hat viele Vorteile.', zh: '居家办公有很多优势。' }] },
  { lemma: 'Verantwortung', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'B1', freq_rank: 980, meaning_zh: '责任', collocations: ['Verantwortung übernehmen 承担责任'], sample_sentences: [{ de: 'Er übernimmt gern Verantwortung.', zh: '他乐于承担责任。' }] },
  { lemma: 'Gewohnheit', pos: 'N', gender: 'die', plural_or_forms: '-en', cefr_level: 'B1', freq_rank: 1450, meaning_zh: '习惯', collocations: ['eine Gewohnheit ändern 改变习惯', 'aus Gewohnheit 出于习惯'], sample_sentences: [{ de: 'Lesen ist zu einer guten Gewohnheit geworden.', zh: '阅读已经成为一个好习惯。' }] },
  { lemma: 'Zukunft', pos: 'N', gender: 'die', plural_or_forms: '(单数)', cefr_level: 'B1', freq_rank: 510, meaning_zh: '未来，将来', collocations: ['in der Zukunft 在未来', 'Pläne für die Zukunft 未来的计划'], sample_sentences: [{ de: 'Niemand kennt die Zukunft genau.', zh: '没有人确切知道未来。' }] },

  // --- A1-B1 Verbs (including Separable & Collocation-heavy Verbs) ---
  { lemma: 'gehen', pos: 'V', gender: null, plural_or_forms: 'geht | ging | ist gegangen', cefr_level: 'A1', freq_rank: 45, meaning_zh: '走，去，进行', collocations: ['spazieren gehen 去散步', 'es geht um + A 涉及/关于……'], sample_sentences: [{ de: 'In dem Artikel geht es um das Lernen.', zh: '这篇文章讲的是学习。' }] },
  { lemma: 'machen', pos: 'V', gender: null, plural_or_forms: 'macht | machte | hat gemacht', cefr_level: 'A1', freq_rank: 52, meaning_zh: '做，制作', collocations: ['eine Pause machen 休息一下', 'Spaß machen 带来乐趣'], sample_sentences: [{ de: 'Wir machen um Mittag eine kurze Pause.', zh: '我们中午休息一会儿。' }] },
  { lemma: 'finden', pos: 'V', gender: null, plural_or_forms: 'findet | fand | hat gefunden', cefr_level: 'A1', freq_rank: 82, meaning_zh: '找到，认为', collocations: ['etwas gut finden 觉得某事不错', 'eine Lösung finden 找到办法'], sample_sentences: [{ de: 'Ich finde die Idee wirklich praktisch.', zh: '我觉得这个主意真的很实用。' }] },
  { lemma: 'warten', pos: 'V', gender: null, plural_or_forms: 'wartet | wartete | hat gewartet', cefr_level: 'A1', freq_rank: 310, meaning_zh: '等待', collocations: ['warten auf + A 等待某人/某事'], sample_sentences: [{ de: 'Ich warte schon zehn Minuten auf den Bus.', zh: '我已经等了十分钟公交车了。' }] },
  { lemma: 'aufstehen', pos: 'V', gender: null, plural_or_forms: 'steht auf | stand auf | ist aufgestanden', is_separable: 1, separable_prefix: 'auf', separable_stem: 'stehen', cefr_level: 'A1', freq_rank: 410, meaning_zh: '起床，站起来', collocations: ['früh aufstehen 早起'], sample_sentences: [{ de: 'Am Montag stehe ich immer um sieben Uhr auf.', zh: '周一我总是七点起床。' }] },
  { lemma: 'einkaufen', pos: 'V', gender: null, plural_or_forms: 'kauft ein | kaufte ein | hat eingekauft', is_separable: 1, separable_prefix: 'ein', separable_stem: 'kaufen', cefr_level: 'A1', freq_rank: 550, meaning_zh: '购物，采购', collocations: ['im Supermarkt einkaufen 在超市购物'], sample_sentences: [{ de: 'Samstags kaufen wir für die ganze Woche ein.', zh: '周六我们会采购一整周的东西。' }] },
  { lemma: 'anfangen', pos: 'V', gender: null, plural_or_forms: 'fängt an | fing an | hat angefangen', is_separable: 1, separable_prefix: 'an', separable_stem: 'fangen', cefr_level: 'A1', freq_rank: 295, meaning_zh: '开始', collocations: ['anfangen mit + D 从……开始'], sample_sentences: [{ de: 'Der Kurs fängt pünktlich um neun Uhr an.', zh: '课程九点准时开始。' }] },
  { lemma: 'einziehen', pos: 'V', gender: null, plural_or_forms: 'zieht ein | zog ein | ist eingezogen', is_separable: 1, separable_prefix: 'ein', separable_stem: 'ziehen', cefr_level: 'A2', freq_rank: 1120, meaning_zh: '搬入，迁入', collocations: ['in eine Wohnung einziehen 搬进一套公寓'], sample_sentences: [{ de: 'Letzte Woche sind wir endlich eingezogen.', zh: '上周我们终于搬进去了。' }] },
  { lemma: 'zurückgeben', pos: 'V', gender: null, plural_or_forms: 'gibt zurück | gab zurück | hat zurückgegeben', is_separable: 1, separable_prefix: 'zurück', separable_stem: 'geben', cefr_level: 'A2', freq_rank: 960, meaning_zh: '归还，退回', collocations: ['ein Buch zurückgeben 还书', 'Pfandflaschen zurückgeben 退还押金瓶'], sample_sentences: [{ de: 'Er gibt die leeren Flaschen im Supermarkt zurück.', zh: '他在超市退还空瓶子。' }] },
  { lemma: 'mitbringen', pos: 'V', gender: null, plural_or_forms: 'bringt mit | brachte mit | hat mitgebracht', is_separable: 1, separable_prefix: 'mit', separable_stem: 'bringen', cefr_level: 'A1', freq_rank: 490, meaning_zh: '随身带来', collocations: ['etwas (A) mitbringen 带上某物'], sample_sentences: [{ de: 'Bringst du morgen dein Wörterbuch mit?', zh: '你明天把词典带来吗？' }] },
  { lemma: 'freuen', pos: 'V', gender: null, plural_or_forms: 'freut | freute | hat gefreut', cefr_level: 'A2', freq_rank: 440, meaning_zh: '高兴，期待', collocations: ['sich freuen auf + A 期待（未来）', 'sich freuen über + A 因（已发生的事）高兴'], sample_sentences: [{ de: 'Ich freue mich sehr auf das Wochenende.', zh: '我非常期待周末。' }] },
  { lemma: 'interessieren', pos: 'V', gender: null, plural_or_forms: 'interessiert | interessierte | hat interessiert', cefr_level: 'A2', freq_rank: 530, meaning_zh: '使感兴趣；对……感兴趣', collocations: ['sich interessieren für + A 对……感兴趣'], sample_sentences: [{ de: 'Viele junge Leute interessieren sich für Technik.', zh: '很多年轻人对科技感兴趣。' }] },
  { lemma: 'erinnern', pos: 'V', gender: null, plural_or_forms: 'erinnert | erinnerte | hat erinnert', cefr_level: 'A2', freq_rank: 570, meaning_zh: '提醒；想起，记得', collocations: ['sich erinnern an + A 想起/记得某事'], sample_sentences: [{ de: 'Ich erinnere mich noch gut an diesen Tag.', zh: '我还清楚记得那一天。' }] },
  { lemma: 'abhängen', pos: 'V', gender: null, plural_or_forms: 'hängt ab | hing ab | hat abgehangen', is_separable: 1, separable_prefix: 'ab', separable_stem: 'hängen', cefr_level: 'B1', freq_rank: 860, meaning_zh: '取决于', collocations: ['abhängen von + D 取决于……'], sample_sentences: [{ de: 'Das hängt ganz vom Wetter ab.', zh: '这完全取决于天气。' }] },
  { lemma: 'teilnehmen', pos: 'V', gender: null, plural_or_forms: 'nimmt teil | nahm teil | hat teilgenommen', is_separable: 1, separable_prefix: 'teil', separable_stem: 'nehmen', cefr_level: 'B1', freq_rank: 770, meaning_zh: '参加，参与', collocations: ['teilnehmen an + D 参加某活动'], sample_sentences: [{ de: 'Sie nimmt an einem Deutschkurs teil.', zh: '她正在参加一个德语班。' }] },
  { lemma: 'lohnen', pos: 'V', gender: null, plural_or_forms: 'lohnt | lohnte | hat gelohnt', cefr_level: 'B1', freq_rank: 1050, meaning_zh: '值得，划算', collocations: ['es lohnt sich 值得', 'sich (für jemanden) lohnen 对某人来说值得'], sample_sentences: [{ de: 'Der Weg ist weit, aber es lohnt sich.', zh: '路虽然远，但很值得。' }] },
  { lemma: 'verstehen', pos: 'V', gender: null, plural_or_forms: 'versteht | verstand | hat verstanden', cefr_level: 'A1', freq_rank: 130, meaning_zh: '理解，明白', collocations: ['gut verstehen 很好地理解', 'sich mit jemandem gut verstehen 与某人相处融洽'], sample_sentences: [{ de: 'Durch den Kontext verstehe ich das Wort.', zh: '通过上下文我理解了这个词。' }] },
  { lemma: 'helfen', pos: 'V', gender: null, plural_or_forms: 'hilft | half | hat geholfen', cefr_level: 'A1', freq_rank: 195, meaning_zh: '帮助（支配 Dativ）', collocations: ['jemandem (D) bei etwas (D) helfen 在某事上帮助某人'], sample_sentences: [{ de: 'Kannst du mir bei dieser Aufgabe helfen?', zh: '你能帮我做这道题吗？' }] },
  { lemma: 'entscheiden', pos: 'V', gender: null, plural_or_forms: 'entscheidet | entschied | hat entschieden', cefr_level: 'B1', freq_rank: 640, meaning_zh: '决定', collocations: ['sich entscheiden für + A 决定选择……'], sample_sentences: [{ de: 'Wir haben uns für den Zug entschieden.', zh: '我们决定坐火车。' }] },
  { lemma: 'vorschlagen', pos: 'V', gender: null, plural_or_forms: 'schlägt vor | schlug vor | hat vorgeschlagen', is_separable: 1, separable_prefix: 'vor', separable_stem: 'schlagen', cefr_level: 'B1', freq_rank: 830, meaning_zh: '建议，提议', collocations: ['jemandem (D) etwas (A) vorschlagen 向某人建议某事'], sample_sentences: [{ de: 'Ich schlage vor, dass wir morgen weiterlesen.', zh: '我建议我们明天接着读。' }] },

  // --- Adjectives, Adverbs & Prepositions ---
  { lemma: 'wichtig', pos: 'Adj', gender: null, plural_or_forms: 'wichtiger | am wichtigsten', cefr_level: 'A1', freq_rank: 110, meaning_zh: '重要的', collocations: ['wichtig für + A 对……重要'], sample_sentences: [{ de: 'Wiederholung ist für das Gedächtnis wichtig.', zh: '重复对记忆很重要。' }] },
  { lemma: 'möglich', pos: 'Adj', gender: null, plural_or_forms: 'möglicher | am鸡', cefr_level: 'A2', freq_rank: 220, meaning_zh: '可能的', collocations: ['so schnell wie möglich 尽快', 'wenn möglich 如果可能的话'], sample_sentences: [{ de: 'Bitte schicken Sie die Antwort so bald wie möglich.', zh: '请尽快发送回复。' }] },
  { lemma: 'verschieden', pos: 'Adj', gender: null, plural_or_forms: null, cefr_level: 'A2', freq_rank: 260, meaning_zh: '不同的，各种各样的', collocations: ['in verschiedenen Situationen 在不同情境下'], sample_sentences: [{ de: 'Man sieht das Wort in verschiedenen Sätzen.', zh: '人们会在不同的句子里看到这个词。' }] },
  { lemma: 'zufrieden', pos: 'Adj', gender: null, plural_or_forms: 'zufriedener | am zufriedensten', cefr_level: 'A2', freq_rank: 670, meaning_zh: '满意的', collocations: ['zufrieden mit + D 对……满意'], sample_sentences: [{ de: 'Ich bin mit meinem Fortschritt zufrieden.', zh: '我对自己的进步感到满意。' }] },
  { lemma: 'pünktlich', pos: 'Adj', gender: null, plural_or_forms: null, cefr_level: 'A2', freq_rank: 820, meaning_zh: '准时的', collocations: ['pünktlich ankommen 准时到达'], sample_sentences: [{ de: 'Der Bus fährt heute ganz pünktlich ab.', zh: '今天公交车非常准时发车。' }] },
  { lemma: 'trotzdem', pos: 'Adv', gender: null, plural_or_forms: null, cefr_level: 'A2', freq_rank: 340, meaning_zh: '尽管如此，仍然（占位副词，后接动词）', collocations: ['Es regnet, trotzdem gehe ich raus.'], sample_sentences: [{ de: 'Das Wort ist schwer, trotzdem merke ich es mir.', zh: '这个词很难，但我还是记住了它。' }] },
  { lemma: 'deshalb', pos: 'Adv', gender: null, plural_or_forms: null, cefr_level: 'A2', freq_rank: 230, meaning_zh: '因此，所以（后直接接动词）', collocations: ['Deshalb lerne ich jeden Tag.'], sample_sentences: [{ de: 'Ich möchte gut lesen, deshalb übe ich täglich.', zh: '我想读得好，所以每天练习。' }] },
  { lemma: 'obwohl', pos: 'Conj', gender: null, plural_or_forms: null, cefr_level: 'B1', freq_rank: 390, meaning_zh: '虽然，尽管（引导尾语序从句）', collocations: ['obwohl + 从句（动词在句末）'], sample_sentences: [{ de: 'Obwohl er müde war, las er noch eine Seite.', zh: '虽然他累了，还是多读了一页。' }] },
  { lemma: 'während', pos: 'Prep', gender: null, plural_or_forms: null, cefr_level: 'B1', freq_rank: 330, meaning_zh: '在……期间（支配 Genitiv）；当……时（连词）', collocations: ['während der Woche 在这一周期间'], sample_sentences: [{ de: 'Während der Pause trinke ich einen Kaffee.', zh: '休息期间我喝一杯咖啡。' }] },
  { lemma: 'wegen', pos: 'Prep', gender: null, plural_or_forms: null, cefr_level: 'B1', freq_rank: 315, meaning_zh: '因为，由于（支配 Genitiv）', collocations: ['wegen des Wetters 因为天气'], sample_sentences: [{ de: 'Wegen des Regens bleiben wir im Café.', zh: '因为下雨，我们待在咖啡馆里。' }] },
];

// Clean typo in möglich superlative before export
SEED_VOCAB.forEach((v) => {
  if (v.lemma === 'möglich') {
    v.plural_or_forms = 'möglicher | am möglichsten';
  }
});

/**
 * 5-question adaptive-band Cold Start micro-diagnostic quiz (zero API latency).
 */
export const PLACEMENT_QUIZ = [
  {
    id: 'q1',
    level: 'A1',
    type: 'gender',
    prompt: '请为名词选择正确的定冠词：___ Wohnung (公寓)',
    options: ['der', 'die', 'das'],
    answer_index: 1,
    note: '-ung 结尾的名词一律为阴性 die',
  },
  {
    id: 'q2',
    level: 'A1',
    type: 'verb_separable',
    prompt: '补全句子（可分动词 aufstehen）：Er ___ jeden Tag um 7 Uhr ___.',
    options: ['aufsteht / -', 'steht / auf', 'steht / an', 'stehe / auf'],
    answer_index: 1,
    note: '现在时主句中，可分动词前缀 auf 移到句末',
  },
  {
    id: 'q3',
    level: 'A2',
    type: 'collocation',
    prompt: '选择正确介词搭配：Ich freue mich sehr ___ das Wochenende.（期待未发生的事）',
    options: ['über', 'für', 'auf', 'an'],
    answer_index: 2,
    note: 'sich freuen auf + A 表示期待将来发生的事',
  },
  {
    id: 'q4',
    level: 'B1',
    type: 'syntax',
    prompt: '选择语序正确的句子：',
    options: [
      'Obwohl ich müde bin, ich lerne weiter.',
      'Obwohl ich bin müde, lerne ich weiter.',
      'Obwohl ich müde bin, lerne ich weiter.',
      'Obwohl bin ich müde, lerne ich weiter.',
    ],
    answer_index: 2,
    note: 'obwohl 引导从句动词 bin 居句末；主句紧接从句占位，因此动词 lerne 居首位',
  },
  {
    id: 'q5',
    level: 'B2',
    type: 'case_prep',
    prompt: '选择正确的冠词格位：___ des starken Regens blieben wir zu Hause.',
    options: ['Trotz', 'Mit', 'Für', 'Ohne'],
    answer_index: 0,
    note: 'trotz（尽管）支配第二格 Genitiv（des starken Regens）',
  },
];

export function seedDatabase(db) {
  for (const item of SEED_VOCAB) {
    upsertVocabEntry(db, { ...item, source: 'seed' });
  }
}
