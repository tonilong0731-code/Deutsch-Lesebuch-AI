/**
 * Server-side content planner for diverse German reading material.
 *
 * The planner owns WHAT an article must be about (domain × scene × text type),
 * while DeepSeek owns the German realisation. It also detects repeats against
 * recent articles so that "review words repeat, but contexts do not".
 */

export const AUTO_TOPIC_PATTERN = /^(|随机|随便|任意|随机主题|自动|auto|random|surprise|给我随机|🎲)$/i;

export const DOMAINS = [
  {
    key: 'life',
    label: '生活居住',
    keywords: ['生活', '日常', '居住', '住房', '租房', '公寓', '搬家', '邻居', '家务', '做饭', '饮食', '装修'],
  },
  {
    key: 'social',
    label: '人际交往',
    keywords: ['人际', '朋友', '邀请', '约会', '聚会', '冲突', '道歉', '沟通', '关系', '家庭', '恋爱', '室友'],
  },
  {
    key: 'city',
    label: '出行与城市',
    keywords: ['出行', '交通', '火车', '公交', '地铁', '机场', '旅行', '城市', '问路', '晚点', '街道', '自行车'],
  },
  {
    key: 'work',
    label: '工作与学习',
    keywords: ['工作', '职场', '面试', '同事', '老板', '会议', '学习', '学校', '课程', '考试', '大学', '作业', '请假'],
  },
  {
    key: 'service',
    label: '消费与服务',
    keywords: ['消费', '购物', '超市', '退货', '服务', '客服', '预约', '银行', '支付', '餐厅', '点餐', '修理', '网购'],
  },
  {
    key: 'health',
    label: '健康与医疗',
    keywords: ['健康', '医生', '医院', '药店', '生病', '疼痛', '睡眠', '运动', '身体', '诊所', '牙医', '压力'],
  },
  {
    key: 'nature',
    label: '自然与环境',
    keywords: ['自然', '环境', '天气', '气候', '动物', '植物', '森林', '海洋', '环保', '季节', '垃圾分类', '公园'],
  },
  {
    key: 'culture',
    label: '科技、历史与文化',
    keywords: ['科技', '历史', '文化', '科学', '宇宙', '星球', '互联网', 'AI', '人工智能', '艺术', '博物馆', '电影', '音乐', '阅读', '书'],
  },
];

export const TEXT_TYPES = [
  {
    key: 'dialogue',
    label: '对话',
    format_instruction:
      '写一段真实的对话：使用 2~3 个有名有姓的说话人，按你来我往的发言推进；每个 paragraph 是一条发言，必须带 speaker 字段；至少 6 个发言回合。允许口语省略，但不要写大段旁白。',
  },
  {
    key: 'narrative',
    label: '叙事',
    format_instruction:
      '写一个有具体场景、开头、转折和结尾的小故事；不要写成流水账；每个段落 2~4 句，主线围绕场景卡中的目标/冲突。',
  },
  {
    key: 'email',
    label: '邮件/消息',
    format_instruction:
      '写一封邮件或一条较长的消息：有明确的收件对象、称呼、正文和结尾；3~5 个短段落；不要写成对话，speaker 字段留空。',
  },
  {
    key: 'notice',
    label: '公告/规则',
    format_instruction:
      '写一则公告、规则或告示：标题 + 若干条清晰信息。每条 1~2 句，可以用短横线或数字开头；不要写成故事，speaker 留空。',
  },
  {
    key: 'news',
    label: '新闻简讯',
    format_instruction:
      '写一则简短的本地新闻或简讯：交代地点、发生了什么、原因或影响；客观语气，2~4 段；不要写成个人日记。',
  },
  {
    key: 'interview',
    label: '访谈',
    format_instruction:
      '写一段采访或问答访谈：主持人与嘉宾交替发言，每个 paragraph 必须带 speaker；至少 6 个回合，问题与回答成对，内容围绕场景卡目标展开。',
  },
  {
    key: 'sachtext',
    label: '事实短文',
    format_instruction:
      '写一篇简短的事实说明文：解释一个概念、现象或事物，带有原因、例子或影响；2~4 段；不要编造数据、人名或引文。',
  },
];

const SCENES = [
  // --- 生活居住 ---
  { key: 'life_move_in', domain: 'life', scene_zh: '搬进新公寓并和房东交接', setting: '新公寓门口与客厅', characters: '刚搬家的租客、房东或房屋管理员', goal: '检查钥匙、水电和房屋状况，商量需要修理的地方', register: 'Sie（正式）' },
  { key: 'life_neighbor_noise', domain: 'life', scene_zh: '邻居噪音与礼貌沟通', setting: '公寓楼走廊或门口', characters: '两位邻居，例如 Lena 和 Herr Weber', goal: '礼貌表达噪音带来的困扰，并一起商量作息安排', register: 'du 或 Sie，按人物关系自然选择' },
  { key: 'life_cooking_plan', domain: 'life', scene_zh: '室友周末做饭与采购分工', setting: '合租公寓的厨房和超市', characters: '两位室友', goal: '决定周末吃什么、谁去采购、如何分摊费用', register: 'du（日常）' },
  // --- 人际交往 ---
  { key: 'social_invitation', domain: 'social', scene_zh: '邀请朋友参加生日聚会', setting: '咖啡馆或手机聊天', characters: '两位朋友', goal: '发出邀请、说明时间地点、协调各自日程', register: 'du（日常）' },
  { key: 'social_apology', domain: 'social', scene_zh: '迟到后的解释与道歉', setting: '餐厅门口或学校走廊', characters: '两位朋友或同学', goal: '解释迟到原因、真诚道歉、提出补救或改约', register: 'du（日常）' },
  { key: 'social_roommate_rules', domain: 'social', scene_zh: '合租室友的家务分工', setting: '三位室友合租的客厅', characters: '三位室友', goal: '讨论家务分配、表达不满并达成新约定', register: 'du（日常）' },
  // --- 出行与城市 ---
  { key: 'city_train_delay', domain: 'city', scene_zh: '火车晚点与换乘咨询', setting: '火车站站台和问询处', characters: '旅客与车站工作人员', goal: '询问晚点原因、确认换乘并了解退票或改签办法', register: 'Sie（正式）' },
  { key: 'city_lost_way', domain: 'city', scene_zh: '在地铁站附近问路', setting: '城市街道和地铁入口', characters: '初来乍到的访客与当地路人', goal: '说明目的地、听懂方向、确认换乘线路', register: 'du 或 Sie' },
  { key: 'city_bike_repair', domain: 'city', scene_zh: '自行车故障与修理店询价', setting: '街角自行车修理店', characters: '车主与修车师傅', goal: '描述故障、询问价格和维修时间', register: 'Sie（正式）' },
  // --- 工作与学习 ---
  { key: 'work_sick_leave', domain: 'work', scene_zh: '打电话向主管请病假', setting: '公司与电话两端', characters: '员工和主管', goal: '说明身体不适、请假、交接手头工作', register: 'Sie（正式）' },
  { key: 'work_job_interview', domain: 'work', scene_zh: '一次求职面试', setting: '公司会议室', characters: '求职者与面试官', goal: '介绍经历、回答情景问题、询问岗位安排', register: 'Sie（正式）' },
  { key: 'work_study_group', domain: 'work', scene_zh: '小组作业分工与截止时间', setting: '图书馆或线上学习群', characters: '三到四位同学', goal: '分配任务、约定截止时间、处理成员意见分歧', register: 'du（同学之间）' },
  // --- 消费与服务 ---
  { key: 'service_return_item', domain: 'service', scene_zh: '商店退货与退款沟通', setting: '商店服务台', characters: '顾客与店员', goal: '说明商品问题、出示小票、要求退款或换货', register: 'Sie（正式）' },
  { key: 'service_restaurant_order', domain: 'service', scene_zh: '餐厅点餐与结账', setting: '餐厅桌边', characters: '两位用餐者与服务员', goal: '点餐、询问推荐和过敏原、结账', register: 'Sie（正式）' },
  { key: 'service_bank_account', domain: 'service', scene_zh: '在银行开户或预约咨询', setting: '银行柜台', characters: '客户与银行职员', goal: '说明开户需求、准备材料、确认预约时间', register: 'Sie（正式）' },
  // --- 健康与医疗 ---
  { key: 'health_doctor_visit', domain: 'health', scene_zh: '打电话预约看医生', setting: '诊所前台与电话', characters: '患者与诊所前台', goal: '描述症状、说明时间限制、预约就诊时间', register: 'Sie（正式）' },
  { key: 'health_pharmacy', domain: 'health', scene_zh: '在药店买药并询问用法', setting: '街角药店', characters: '顾客与药剂师', goal: '说明症状、询问用法用量和注意事项', register: 'Sie（正式）' },
  { key: 'health_sleep_stress', domain: 'health', scene_zh: '朋友之间聊睡眠与压力', setting: '晚上散步或视频通话', characters: '两位朋友', goal: '分享近况、给出建议、互相支持', register: 'du（朋友）' },
  // --- 自然与环境 ---
  { key: 'nature_weather_plan', domain: 'nature', scene_zh: '查看天气预报后决定周末计划', setting: '家里客厅或手机聊天', characters: '家人或朋友', goal: '根据天气比较活动方案、做出决定', register: 'du（日常）' },
  { key: 'nature_recycling', domain: 'nature', scene_zh: '公寓垃圾分类与环保规则', setting: '公寓垃圾房', characters: '新住户与邻居', goal: '询问分类规则、澄清错误投放、约定下次注意', register: 'du 或 Sie' },
  { key: 'nature_park_walk', domain: 'nature', scene_zh: '公园散步时观察季节变化', setting: '城市公园', characters: '朋友、家人或带孩子的家长', goal: '描述看到的动植物和天气变化，分享感受', register: 'du（日常）' },
  // --- 科技、历史与文化 ---
  { key: 'culture_museum_visit', domain: 'culture', scene_zh: '博物馆参观与展览讨论', setting: '博物馆入口和展厅', characters: '两位朋友或参观者', goal: '买票、选择路线、讨论最喜欢的展品', register: 'du 或 Sie' },
  { key: 'culture_ai_everyday', domain: 'culture', scene_zh: '聊天：手机和人工智能对日常的影响', setting: '咖啡馆或线上聊天', characters: '两位朋友或同事', goal: '比较便利与担忧、表达观点、提出建议', register: 'du（朋友/同事）' },
  { key: 'culture_book_club', domain: 'culture', scene_zh: '读书会推荐一本书', setting: '图书馆或咖啡馆', characters: '三位书友', goal: '推荐一本书、说明理由、约定下次阅读主题', register: 'du 或 Sie' },
];

const DOMAIN_MAP = new Map(DOMAINS.map((d) => [d.key, d]));
const TYPE_MAP = new Map(TEXT_TYPES.map((t) => [t.key, t]));
const SCENE_MAP = new Map(SCENES.map((s) => [s.key, s]));

const STOPWORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines',
  'und', 'oder', 'aber', 'denn', 'dass', 'weil', 'obwohl', 'wenn', 'als', 'wie', 'wo', 'was',
  'wer', 'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'man', 'mein', 'meine', 'meinen', 'dein',
  'sein', 'seine', 'unser', 'unsere', 'nicht', 'kein', 'keine', 'keinen', 'mit', 'nach', 'aus',
  'bei', 'von', 'zu', 'zum', 'zur', 'in', 'im', 'am', 'an', 'auf', 'für', 'über', 'unter', 'vor',
  'hinter', 'neben', 'zwischen', 'durch', 'gegen', 'um', 'ohne', 'sich', 'auch', 'noch', 'schon',
  'mal', 'sehr', 'viel', 'viele', 'mehr', 'so', 'da', 'dann', 'dort', 'hier', 'jetzt', 'heute',
  'morgen', 'gestern', 'immer', 'oft', 'wieder', 'nur', 'doch', 'ja', 'nein', 'bitte', 'danke',
  'kann', 'kannst', 'können', 'ist', 'sind', 'war', 'waren', 'hat', 'haben', 'hatte', 'hatten',
  'wird', 'werden', 'wurde', 'wurden', 'bin', 'bist', 'sei', 'muss', 'müssen', 'will', 'wollen',
  'soll', 'sollen', 'darf', 'dürfen', 'mag', 'mögen', 'macht', 'machen', 'geht', 'gehen', 'gibt',
]);

export function createSeededRng(seed = 1) {
  let state = (Number(seed) || 1) >>> 0;
  return function rng() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeRequestedTopic(topic) {
  const raw = String(topic ?? '').trim();
  if (!raw || AUTO_TOPIC_PATTERN.test(raw) || /^随机/.test(raw)) return '';
  return raw;
}

export function inferDomainFromTopic(topic) {
  const raw = String(topic || '').trim().toLowerCase();
  if (!raw) return null;
  for (const domain of DOMAINS) {
    if (raw === domain.key || raw === domain.label.toLowerCase()) return domain.key;
    if (domain.keywords.some((kw) => raw.includes(kw.toLowerCase()))) return domain.key;
  }
  return null;
}

export function getArticlePlan(article) {
  if (!article) return null;
  let plan = article.content_plan;
  if (typeof plan === 'string') {
    try { plan = JSON.parse(plan); } catch { return null; }
  }
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return null;
  if (!plan.domain || !plan.text_type) return null;
  return plan;
}

export function domainLabel(key) {
  return DOMAIN_MAP.get(key)?.label || key || '综合';
}

export function textTypeLabel(key) {
  return TYPE_MAP.get(key)?.label || key || '综合';
}

export function getScene(sceneKey) {
  return SCENE_MAP.get(sceneKey) || null;
}

export function extractOpeningSentence(paragraphs, maxChars = 260) {
  const first = Array.isArray(paragraphs) ? paragraphs.find((p) => p?.text_de) : null;
  const text = String(first?.text_de || '').trim();
  if (!text) return '';
  const match = text.match(/^.*?[.!?](?=\s|$)/);
  return (match ? match[0] : text).slice(0, maxChars).trim();
}

export function germanWords(text) {
  return (String(text || '').toLowerCase().match(/[a-zäöüß]+/g) || []);
}

export function extractContentWords(text, excluded = []) {
  const excludedSet = new Set(Array.from(excluded, (w) => String(w || '').toLowerCase()));
  const words = germanWords(text).filter((w) => w.length > 2 && !STOPWORDS.has(w) && !excludedSet.has(w));
  return Array.from(new Set(words));
}

function hasSharedNgram(wordsA, wordsB, n = 4) {
  if (wordsA.length < n || wordsB.length < n) {
    return wordsA.join(' ') !== '' && wordsA.join(' ') === wordsB.join(' ');
  }
  const gramsA = new Set();
  for (let i = 0; i <= wordsA.length - n; i++) gramsA.add(wordsA.slice(i, i + n).join(' '));
  for (let i = 0; i <= wordsB.length - n; i++) {
    if (gramsA.has(wordsB.slice(i, i + n).join(' '))) return true;
  }
  return false;
}

function normalizeForCompare(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[„“”"‚‘’']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function weightedPick(items, weightFn, rng = Math.random) {
  const weighted = items.map((item) => ({ item, weight: Math.max(0, weightFn(item)) }));
  const total = weighted.reduce((sum, x) => sum + x.weight, 0);
  if (total <= 0) return items[Math.floor(rng() * items.length) % Math.max(1, items.length)];
  let roll = rng() * total;
  for (const entry of weighted) {
    roll -= entry.weight;
    if (roll <= 0) return entry.item;
  }
  return weighted[weighted.length - 1].item;
}

function getCellStats(articles) {
  const stats = new Map();
  for (const article of articles || []) {
    const plan = getArticlePlan(article);
    if (!plan) continue;
    const key = `${plan.domain}::${plan.text_type}`;
    if (!stats.has(key)) stats.set(key, { completed: 0, pending: 0 });
    const entry = stats.get(key);
    if (article.read_status === 'completed') entry.completed += 1;
    else entry.pending += 1;
  }
  return stats;
}

export function planArticle({
  profile = {},
  articles = [],
  requestedTopic = '',
  requestedTextType = '',
  requestedDomain = '',
  requestedSceneKey = '',
  rng = Math.random,
} = {}) {
  const recent = Array.isArray(articles) ? articles : [];
  const recentPlans = recent.map(getArticlePlan).filter(Boolean);
  const stats = getCellStats(recent);
  const customTopic = normalizeRequestedTopic(requestedTopic);
  const explicitType = TYPE_MAP.has(requestedTextType) ? requestedTextType : '';
  const explicitDomain = DOMAIN_MAP.has(requestedDomain) ? requestedDomain : '';
  const recentDomains = recentPlans.slice(0, 2).map((p) => p.domain);
  const recentTypes = recentPlans.slice(0, 2).map((p) => p.text_type);
  const recentScenes = recentPlans.slice(0, 4).map((p) => p.scene_key);

  const preferenceText = (profile.topic_preferences || []).join(' ').toLowerCase();

  const chooseAutoDomain = () => {
    return weightedPick(DOMAINS, (domain) => {
      const domainStats = Array.from(stats.entries())
        .filter(([key]) => key.startsWith(`${domain.key}::`))
        .map(([, v]) => v);
      const completed = domainStats.reduce((s, v) => s + v.completed, 0);
      const pending = domainStats.reduce((s, v) => s + v.pending, 0);
      let weight = 1 / (1 + completed * 4 + pending * 1.5);
      if (recentDomains.includes(domain.key)) weight *= 0.15;
      if (
        preferenceText.includes(domain.label.toLowerCase())
        || domain.keywords.some((kw) => preferenceText.includes(kw.toLowerCase()))
      ) {
        weight *= 1.8;
      }
      return weight * (0.85 + rng() * 0.3);
    }, rng);
  };

  const inferredDomain = explicitDomain || (customTopic ? inferDomainFromTopic(customTopic) : null);
  const domain = DOMAIN_MAP.get(inferredDomain) || DOMAIN_MAP.get(chooseAutoDomain().key);

  const chooseTextType = () => {
    const fresh = TEXT_TYPES.filter((t) => !recentTypes.includes(t.key));
    const pool = fresh.length ? fresh : TEXT_TYPES;
    return weightedPick(pool, (type) => {
      const cell = stats.get(`${domain.key}::${type.key}`) || { completed: 0, pending: 0 };
      let weight = 1 / (1 + cell.completed * 3 + cell.pending);
      if (recentTypes.includes(type.key)) weight *= 0.08;
      return weight * (0.9 + rng() * 0.25);
    }, rng);
  };

  const textType = TYPE_MAP.get(explicitType) || TYPE_MAP.get(chooseTextType().key);

  const scenePool = SCENES.filter((s) => s.domain === domain.key);
  const freshScenes = scenePool.filter((s) => !recentScenes.includes(s.key));
  const availableScenes = freshScenes.length ? freshScenes : scenePool;
  const usageByScene = new Map();
  for (const plan of recentPlans) {
    if (plan.scene_key) usageByScene.set(plan.scene_key, (usageByScene.get(plan.scene_key) || 0) + 1);
  }
  const explicitScene = requestedSceneKey ? SCENE_MAP.get(requestedSceneKey) : null;
  const scene = explicitScene && explicitScene.domain === domain.key
    ? explicitScene
    : weightedPick(availableScenes, (candidate) => {
        const used = usageByScene.get(candidate.key) || 0;
        let weight = 1 / (1 + used);
        if (recentScenes.includes(candidate.key)) weight *= 0.05;
        return weight * (0.9 + rng() * 0.25);
      }, rng);

  return {
    blueprint_key: `${scene.key}::${textType.key}`,
    domain: domain.key,
    domain_label: domain.label,
    text_type: textType.key,
    text_type_label: textType.label,
    scene_key: scene.key,
    scene_zh: scene.scene_zh,
    setting: scene.setting,
    characters: scene.characters,
    communication_goal: scene.goal,
    register: scene.register,
    format_instruction: textType.format_instruction,
    source: 'generated',
    requested_topic: customTopic || null,
    requested_domain: explicitDomain || null,
    requested_text_type: explicitType || null,
  };
}

export function buildExposureMap(articles = []) {
  const cells = [];
  const index = new Map();
  for (const domain of DOMAINS) {
    for (const type of TEXT_TYPES) {
      const cell = {
        domain: domain.key,
        domain_label: domain.label,
        text_type: type.key,
        text_type_label: type.label,
        completed: 0,
        pending: 0,
        unlocked: false,
      };
      cells.push(cell);
      index.set(`${domain.key}::${type.key}`, cell);
    }
  }
  for (const article of articles || []) {
    const plan = getArticlePlan(article);
    if (!plan) continue;
    const cell = index.get(`${plan.domain}::${plan.text_type}`);
    if (!cell) continue;
    if (article.read_status === 'completed') cell.completed += 1;
    else cell.pending += 1;
  }
  for (const cell of cells) cell.unlocked = cell.completed > 0;

  const domainSummary = DOMAINS.map((domain) => {
    const domainCells = cells.filter((c) => c.domain === domain.key);
    return {
      key: domain.key,
      label: domain.label,
      unlocked_cells: domainCells.filter((c) => c.unlocked).length,
      total_cells: domainCells.length,
      completed_articles: domainCells.reduce((sum, c) => sum + c.completed, 0),
    };
  });
  const typeSummary = TEXT_TYPES.map((type) => {
    const typeCells = cells.filter((c) => c.text_type === type.key);
    return {
      key: type.key,
      label: type.label,
      unlocked_cells: typeCells.filter((c) => c.unlocked).length,
      total_cells: typeCells.length,
    };
  });

  return {
    domains: DOMAINS.map(({ key, label, keywords }) => ({ key, label, keywords })),
    text_types: TEXT_TYPES.map(({ key, label, format_instruction }) => ({ key, label, format_instruction })),
    cells,
    domain_summary: domainSummary,
    text_type_summary: typeSummary,
    total_cells: cells.length,
    unlocked_cells: cells.filter((c) => c.unlocked).length,
    pending_cells: cells.filter((c) => c.pending > 0).length,
  };
}

export function detectDiversityIssues(generated, {
  plan = null,
  recentArticles = [],
  recentWordContexts = {},
  reviewLemmas = [],
} = {}) {
  const issues = [];
  if (!generated || typeof generated !== 'object') return ['generated_output_missing'];
  const paragraphs = Array.isArray(generated.paragraphs) ? generated.paragraphs : [];
  const title = String(generated.title_de || '').trim();
  const opening = extractOpeningSentence(paragraphs);
  const titleWords = germanWords(title);
  const openingWords = germanWords(opening);
  const recent = Array.isArray(recentArticles) ? recentArticles : [];

  for (const recentArticle of recent.slice(0, 6)) {
    if (!recentArticle) continue;
    const recentTitle = String(recentArticle.title_de || '');
    if (title && normalizeForCompare(title) === normalizeForCompare(recentTitle)) {
      issues.push(`title_repeats_recent:${recentTitle}`);
    } else if (titleWords.length && germanWords(recentTitle).length && hasSharedNgram(titleWords, germanWords(recentTitle), 3)) {
      issues.push(`title_phrase_overlap:${recentTitle}`);
    }
    const recentOpening = String(recentArticle.opening_sentence || '');
    if (opening && recentOpening && hasSharedNgram(openingWords, germanWords(recentOpening), 4)) {
      issues.push(`opening_sentence_reused:${recentTitle}`);
    }
  }

  const excluded = new Set(reviewLemmas.map((w) => String(w || '').toLowerCase()));
  for (const item of generated.vocab_in_context || []) {
    if (item?.lemma) excluded.add(String(item.lemma).toLowerCase());
    for (const sf of item?.surface_forms_used || []) {
      for (const w of germanWords(sf)) excluded.add(w);
    }
  }
  const candidateWords = new Set(extractContentWords(paragraphs.map((p) => p?.text_de || '').join(' '), excluded));
  for (const recentArticle of recent.slice(0, 5)) {
    const recentWords = new Set(recentArticle?.content_words || []);
    if (!candidateWords.size || !recentWords.size) continue;
    let intersection = 0;
    for (const w of candidateWords) if (recentWords.has(w)) intersection++;
    const union = candidateWords.size + recentWords.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    if (jaccard >= 0.42) {
      issues.push(`content_overlap_high:${jaccard.toFixed(2)}:${recentArticle?.title_de || ''}`);
    }
  }

  if (plan?.scene_key) {
    const recentScenes = recent.slice(0, 4).map((a) => a?.scene_key).filter(Boolean);
    if (recentScenes.includes(plan.scene_key)) issues.push(`scene_reused:${plan.scene_key}`);
  }

  const normalizedCandidates = new Map();
  for (const item of generated.vocab_in_context || []) {
    if (!item?.lemma || !item.sentence_example) continue;
    const lemma = String(item.lemma).toLowerCase();
    const candidateNorm = normalizeForCompare(item.sentence_example);
    normalizedCandidates.set(lemma, candidateNorm);
    for (const oldSentence of recentWordContexts?.[item.lemma] || recentWordContexts?.[lemma] || []) {
      const oldNorm = normalizeForCompare(oldSentence);
      if (!oldNorm) continue;
      if (candidateNorm === oldNorm || hasSharedNgram(germanWords(candidateNorm), germanWords(oldNorm), 4)) {
        issues.push(`target_word_context_reused:${item.lemma}`);
        break;
      }
    }
  }

  return Array.from(new Set(issues));
}

export function getSceneLabel(plan) {
  if (!plan) return '';
  return plan.scene_zh || SCENE_MAP.get(plan.scene_key)?.scene_zh || '';
}
