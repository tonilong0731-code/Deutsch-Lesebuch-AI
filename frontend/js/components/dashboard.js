import { api } from '../api.js';
import { escapeHtml, genderBadgeHtml, showToast } from '../state.js';

function sortKlexikonCatalog(items = []) {
  return [...items].sort((a, b) => {
    const importedDiff = Number(Boolean(b.imported)) - Number(Boolean(a.imported));
    if (importedDiff) return importedDiff;
    return String(a.title_de || '').localeCompare(String(b.title_de || ''), 'de');
  });
}

export function createDashboardController({ onOpenArticle, onRefresh }) {
  let activeTab = 'ai'; // ai | klexikon | import
  let genTopic = '';
  let genDomain = '';
  let genTextType = '';
  let genSceneKey = '';
  let genWordCount = 220;
  let genMode = 'standard';
  let generating = false;
  let advancedOpen = false;

  let importTitle = '';
  let importText = '';
  let importing = false;

  let klexQuery = '';
  let klexDomain = '';
  let klexVisibleCount = 12;
  let klexPreviewKey = null;
  let klexImporting = null; // { key, withExercises }
  let klexError = '';
  let mapModalOpen = false;

  let storeDashboard = null;
  let storeNextPlan = null;
  let storeCatalog = [];
  let rerenderView = null;

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (klexPreviewKey) {
        if (klexImporting) return;
        klexPreviewKey = null;
        klexError = '';
        rerenderView?.();
      } else if (mapModalOpen) {
        mapModalOpen = false;
        rerenderView?.();
      }
    });
  }

  function getExposureMap() {
    return storeDashboard?.exposure_map || {
      domains: [], text_types: [], cells: [], domain_summary: [],
      unlocked_cells: 0, total_cells: 0,
    };
  }

  function getEffectivePlan() {
    const domains = getExposureMap().domains || [];
    const types = getExposureMap().text_types || [];
    const hasOverride = Boolean(genTopic || genDomain || genTextType || genSceneKey);
    if (!hasOverride && storeNextPlan) {
      return {
        ...storeNextPlan,
        kicker: '系统已避开最近内容，为你选好下一篇',
        hasOverride: false,
      };
    }
    if (!hasOverride) {
      return {
        kicker: '系统会为你挑一个未覆盖的语境',
        hasOverride: false,
        domain_label: '',
        text_type_label: '',
        scene_zh: '',
      };
    }
    const domain = domains.find((d) => d.key === genDomain);
    const type = types.find((t) => t.key === genTextType);
    const recommendedScene = genSceneKey && storeNextPlan?.scene_key === genSceneKey ? storeNextPlan : null;
    return {
      kicker: '已按你的选择定制',
      hasOverride: true,
      domain: genDomain,
      domain_label: domain?.label || '',
      text_type: genTextType,
      text_type_label: type?.label || '',
      scene_key: genSceneKey,
      scene_zh: recommendedScene?.scene_zh || '',
      register: recommendedScene?.register || '',
      requested_topic: genTopic || null,
    };
  }

  function getEffectiveRequest() {
    const hasOverride = Boolean(genTopic || genDomain || genTextType || genSceneKey);
    if (!hasOverride && storeNextPlan) {
      return {
        topic: '',
        domain: storeNextPlan.domain || '',
        text_type: storeNextPlan.text_type || '',
        scene_key: storeNextPlan.scene_key || '',
        word_count_target: genWordCount,
      };
    }
    return {
      topic: genTopic,
      domain: genDomain,
      text_type: genTextType,
      scene_key: genSceneKey,
      word_count_target: genWordCount,
    };
  }

  function planTitleText(plan) {
    const domain = plan.domain_label || plan.domain || '';
    const type = plan.text_type_label || plan.text_type || '';
    if (!domain && !type) return '自动匹配议题 · 自动选择体裁';
    return `${domain || '自动匹配议题'} · ${type || '自动选择体裁'}`;
  }

  function planSceneText(plan) {
    if (plan.scene_zh) return plan.scene_zh;
    if (plan.requested_topic || genTopic) return `围绕「${plan.requested_topic || genTopic}」写作`;
    if (plan.domain || plan.text_type || genDomain || genTextType) {
      return '系统会在这个议题与体裁中挑一个最近未用过的具体场景';
    }
    return '系统会从你未覆盖的语境里挑一个具体场景';
  }

  function planMetaText(plan) {
    const parts = [`约 ${genWordCount} 词`];
    if (plan.register) parts.push(`语域：${plan.register}`);
    if (plan.requested_topic) parts.push(`自定义主题：${plan.requested_topic}`);
    return parts.join(' · ');
  }

  function updatePlanPreviewDom(root) {
    const plan = getEffectivePlan();
    const setText = (selector, text) => {
      const el = root.querySelector(selector);
      if (el) el.textContent = text;
    };
    setText('#ai-plan-kicker', plan.kicker || '');
    setText('#ai-plan-title', planTitleText(plan));
    setText('#ai-plan-scene', planSceneText(plan));
    setText('#ai-plan-meta', planMetaText(plan));
    const resetBtn = root.querySelector('#btn-ai-plan-reset');
    if (resetBtn) resetBtn.textContent = plan.hasOverride ? '清空自定义' : '换一个规划';
  }

  function renderPlanPreview(plan) {
    return `
      <div class="plan-preview" id="ai-plan-preview">
        <div class="plan-preview-head">
          <div class="eyebrow" id="ai-plan-kicker">${escapeHtml(plan.kicker || '')}</div>
          <button type="button" class="text-link" id="btn-ai-plan-reset">${plan.hasOverride ? '清空自定义' : '换一个规划'}</button>
        </div>
        <div class="plan-preview-title" id="ai-plan-title">${escapeHtml(planTitleText(plan))}</div>
        <div class="plan-preview-scene" id="ai-plan-scene">${escapeHtml(planSceneText(plan))}</div>
        <div class="plan-meta" id="ai-plan-meta">${escapeHtml(planMetaText(plan))}</div>
      </div>
    `;
  }

  function renderStats(dashboard) {
    const { profile, stats } = dashboard;
    return `
      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-label">当前能力水位</div>
          <div class="stat-value" style="color:var(--accent);">${escapeHtml(profile.cefr_label)}</div>
          <div class="muted">连续分 ${profile.cefr_score} · 估测词汇 ${profile.estimated_vocab_count}</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">今日待复习暴露</div>
          <div class="stat-value" style="color:${stats.due_count > 0 ? '#c77700' : '#198754'};">${stats.due_count}</div>
          <div class="muted">总追踪词条 ${stats.total_vocab_tracked}（已熟 ${stats.known_words}）</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">顽固难词</div>
          <div class="stat-value" style="color:${stats.stubborn_count > 0 ? '#d1384f' : 'inherit'};">${stats.stubborn_count}</div>
          <div class="muted">词性待加强 ${stats.weak_gender_count} 个</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">累计阅读沉浸</div>
          <div class="stat-value">${profile.total_words_read} <span style="font-size:0.9rem;font-weight:400;">词</span></div>
          <div class="muted">已完成 ${profile.articles_completed} 篇文章</div>
        </div>
      </div>
    `;
  }

  function renderAiTab(dashboard, plan) {
    const domains = getExposureMap().domains || [];
    const types = getExposureMap().text_types || [];
    const stubbornCount = dashboard.stats?.stubborn_count || 0;
    return `
      <div class="tab-panel" role="tabpanel" aria-label="AI 定制阅读">
        <p class="tab-lead">系统会避开你最近读过的场景，把今天到期的复习词放进一个新的语境里。</p>
        ${renderPlanPreview(plan)}
        <div class="cta-row">
          <button type="button" class="btn btn-primary btn-lg" id="btn-gen-standard" ${generating ? 'disabled' : ''}>
            ${generating && genMode === 'standard' ? '正在生成文章与练习…' : '开始生成'}
          </button>
          <button type="button" class="btn" id="btn-gen-stubborn" ${generating || stubbornCount === 0 ? 'disabled' : ''}
            title="${stubbornCount === 0 ? '先在词库里把难记的词标为顽固词' : '用多次遗忘的词编一个短故事'}">
            ${generating && genMode === 'stubborn_story' ? '正在创作顽固词故事…' : `顽固词故事${stubbornCount ? ` (${stubbornCount})` : ''}`}
          </button>
        </div>
        ${generating ? `
          <div class="generating-note" role="status">
            <span class="pulse-dot" aria-hidden="true"></span>
            ${genMode === 'stubborn_story'
              ? '正在把顽固词编进一个短故事并生成练习，请稍等…'
              : '正在写文章并生成阅读理解、词性搭配和两句翻译，通常需要 10–30 秒…'}
          </div>
        ` : ''}
        <details class="advanced-options" id="ai-advanced" ${advancedOpen ? 'open' : ''}>
          <summary>想自己指定？主题、议题、体裁与字数</summary>
          <div class="advanced-grid">
            <div>
              <label class="field-label" for="inp-gen-topic">自定义主题（可选）</label>
              <input type="text" id="inp-gen-topic" name="topic" autocomplete="off" value="${escapeHtml(genTopic)}" placeholder="例如：向房东报修、退货、火车晚点…" />
            </div>
            <div>
              <label class="field-label" for="sel-gen-len">目标字数</label>
              <select id="sel-gen-len" name="word_count">
                <option value="150" ${genWordCount === 150 ? 'selected' : ''}>短篇 ~150 词</option>
                <option value="220" ${genWordCount === 220 ? 'selected' : ''}>标准 ~220 词</option>
                <option value="320" ${genWordCount === 320 ? 'selected' : ''}>长篇 ~320 词</option>
              </select>
            </div>
            <div class="span-2">
              <label class="field-label">议题领域（可不选）</label>
              <div class="chip-list">
                <button type="button" class="chip ${genDomain === '' ? 'selected' : ''}" data-gen-domain="">自动</button>
                ${domains.map((d) => `<button type="button" class="chip ${genDomain === d.key ? 'selected' : ''}" data-gen-domain="${escapeHtml(d.key)}">${escapeHtml(d.label)}</button>`).join('')}
              </div>
            </div>
            <div class="span-2">
              <label class="field-label" for="sel-gen-type">体裁</label>
              <select id="sel-gen-type" name="text_type">
                <option value="" ${genTextType === '' ? 'selected' : ''}>自动选择（避开最近使用）</option>
                ${types.map((t) => `<option value="${escapeHtml(t.key)}" ${genTextType === t.key ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
              </select>
            </div>
          </div>
          <p class="field-hint">留空或选“自动”时，系统优先挑你还没覆盖的语境；也可以点击右侧“查看完整地图”指定一个格子。</p>
        </details>
      </div>
    `;
  }

  function renderKlexikonTab() {
    const catalog = storeCatalog;
    const importedCount = catalog.filter((item) => item.imported).length;
    const countByDomain = new Map();
    for (const item of catalog) countByDomain.set(item.domain, (countByDomain.get(item.domain) || 0) + 1);
    const domainOrder = (getExposureMap().domains || []).map((d) => d.key).filter((key) => countByDomain.has(key));
    for (const key of countByDomain.keys()) if (!domainOrder.includes(key)) domainOrder.push(key);
    const filterChips = domainOrder.map((key) => {
      const item = catalog.find((entry) => entry.domain === key);
      return { key, label: item?.domain_label || key, count: countByDomain.get(key) || 0 };
    });
    return `
      <div class="tab-panel" role="tabpanel" aria-label="Klexikon 真实阅读">
        <div class="library-intro">
          <p class="tab-lead" style="margin:0 0 12px;">Klexikon 是写给 8–13 岁孩子的德语百科。语言比新闻简单，内容真实。先搜索或按主题筛选，再决定是直接读原文，还是让 AI 配套出题。</p>
          <div class="library-stats"><strong>${catalog.length}</strong> 篇原文<span class="muted"> · 已导入 ${importedCount} 篇</span></div>
        </div>
        <div class="klex-toolbar">
          <label class="search-box">
            <span class="sr-only">搜索 Klexikon 文章</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
            <input type="search" id="inp-klex-search" name="klexikon_search" value="${escapeHtml(klexQuery)}" placeholder="搜索标题或主题，例如 Klima、动物、宇宙…" autocomplete="off" />
          </label>
          <div class="chip-list klex-filter-row">
            <button type="button" class="chip ${klexDomain === '' ? 'selected' : ''}" data-klex-filter="">全部 ${catalog.length}</button>
            ${filterChips.map((d) => `<button type="button" class="chip ${klexDomain === d.key ? 'selected' : ''}" data-klex-filter="${escapeHtml(d.key)}">${escapeHtml(d.label)} ${d.count}</button>`).join('')}
          </div>
        </div>
        <div class="klex-result-bar">
          <span class="muted" id="klex-result-count" aria-live="polite">找到 ${catalog.length} 篇 · 当前显示 ${Math.min(klexVisibleCount, catalog.length)} 篇</span>
          <span class="muted">已导入的文章排在前面</span>
        </div>
        <div class="klex-grid" id="klex-grid">
          ${catalog.map((item, idx) => {
            const searchText = [item.title_de, item.title_zh, item.domain_label, item.excerpt].filter(Boolean).join(' ').toLowerCase();
            return `
              <button type="button" class="klex-card ${item.imported ? 'is-imported' : ''}" data-klex-card data-klex-key="${escapeHtml(item.key)}" data-domain="${escapeHtml(item.domain || '')}" data-imported-id="${item.imported_id || ''}" data-search="${escapeHtml(searchText)}" ${idx >= klexVisibleCount ? 'hidden' : ''}>
                <span class="klex-card-top">
                  <span class="klex-domain">${escapeHtml(item.domain_label || '')}</span>
                  ${item.imported ? `<span class="klex-imported">${item.read_status === 'completed' ? '已读' : '已导入'}</span>` : ''}
                </span>
                <span class="klex-card-title">${escapeHtml(item.title_de)}</span>
                <span class="klex-card-zh">${escapeHtml(item.title_zh || '')}</span>
                <span class="klex-card-footer">
                  <span>${escapeHtml(item.level_hint || 'A2–B1')} · ${item.word_count || 0} 词</span>
                  <span class="klex-card-cta">${item.imported ? '继续阅读 →' : '查看原文 →'}</span>
                </span>
              </button>
            `;
          }).join('')}
        </div>
        <div class="empty-state" id="klex-empty" hidden>没有找到匹配的文章。换个关键词，或者选择“全部”主题再看看。</div>
        <div class="klex-more-row">
          <button type="button" class="btn btn-sm" id="btn-klex-more" ${catalog.length <= klexVisibleCount ? 'hidden' : ''}>再显示 12 篇</button>
        </div>
        <p class="library-footnote">原文来自 Klexikon，许可为 CC BY-SA 4.0。导入后会保留来源署名和原文链接。</p>
      </div>
    `;
  }

  function renderImportTab() {
    return `
      <div class="tab-panel" role="tabpanel" aria-label="导入自己的文本">
        <p class="tab-lead">粘贴任意德语新闻、短文或你想读的段落。导入后本地自动分词并高亮词库里的旧词，不消耗 DeepSeek Token。</p>
        <div class="import-form">
          <label class="field-label" for="inp-import-title">文章标题（可选）</label>
          <input type="text" id="inp-import-title" name="import_title" autocomplete="off" value="${escapeHtml(importTitle)}" placeholder="例如：柏林租房经历…" />
          <label class="field-label" for="inp-import-text">德语正文</label>
          <textarea id="inp-import-text" name="import_text" rows="7" placeholder="在此粘贴德语正文…">${escapeHtml(importText)}</textarea>
          <div class="form-row-between">
            <span class="field-hint">导入后可以点词查释义，并把生词纳入复习曲线。</span>
            <button type="button" class="btn btn-primary" id="btn-import-text" ${importing ? 'disabled' : ''}>
              ${importing ? '正在导入…' : '导入并开始阅读'}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderSidePanel(dashboard) {
    const map = getExposureMap();
    const total = map.total_cells || 0;
    const unlocked = map.unlocked_cells || 0;
    const pct = total ? Math.round((unlocked / total) * 100) : 0;
    const nextPlan = storeNextPlan;
    const duePreview = dashboard.due_preview || [];
    return `
      <aside class="home-side">
        <div class="card side-card">
          <div class="side-card-head">
            <h2>语境覆盖</h2>
            <span class="progress-number">${unlocked}<span>/${total}</span></span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${unlocked}" aria-label="已解锁语境 ${unlocked} / ${total}">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
          <p class="muted small">每完成一篇并结算，就会点亮一个“议题 × 体裁”格子。</p>
          ${nextPlan ? `
            <div class="next-plan-card">
              <div class="eyebrow">下一篇建议</div>
              <div class="next-plan-title">${escapeHtml(nextPlan.domain_label || nextPlan.domain || '')} · ${escapeHtml(nextPlan.text_type_label || nextPlan.text_type || '')}</div>
              <div class="muted small">${escapeHtml(nextPlan.scene_zh || '')}</div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-use-next-plan" ${generating ? 'disabled' : ''}>
                ${generating ? '正在生成…' : '用这个建议开始'}
              </button>
            </div>
          ` : ''}
          <button type="button" class="btn btn-ghost btn-sm side-map-btn" id="btn-open-map">查看完整地图 →</button>
          <hr class="section-divider" />
          <div class="due-mini">
            <div class="eyebrow">今天到期的复习词</div>
            ${duePreview.length ? `
              <div class="chip-list due-chip-list">
                ${duePreview.slice(0, 6).map((w) => `
                  <span class="chip due-chip" title="${escapeHtml(w.lemma || '')} ${escapeHtml(w.meaning_zh || '')}">
                    ${genderBadgeHtml(w.pos, w.gender)}
                    <span>${escapeHtml(w.lemma || '')}</span>
                  </span>
                `).join('')}
              </div>
            ` : `<p class="muted small" style="margin-bottom:0;">今天没有到期词，可以安心读一篇新文章。</p>`}
          </div>
        </div>
      </aside>
    `;
  }

  function renderRecentArticles(articles) {
    return `
      <div class="card recent-card">
        <h2 class="card-title">
          <span>最近阅读</span>
          <span class="muted" style="font-weight:400;">${articles.length} 篇</span>
        </h2>
        ${articles.length === 0 ? `
          <div class="empty-state">还没有文章。上面的“AI 定制阅读”和“Klexikon 真实阅读”都可以开始第一篇。</div>
        ` : `
          <div class="article-list">
            ${articles.map((a) => {
              const plan = a.content_plan && typeof a.content_plan === 'object' ? a.content_plan : {};
              const modeLabel = a.mode === 'stubborn_story' ? '顽固词故事' : a.mode === 'klexikon' ? 'Klexikon 原文' : a.mode === 'imported' ? '导入文本' : 'AI 定制';
              return `
                <button type="button" class="article-item" data-open-article="${a.id}">
                  <span class="article-main">
                    <span class="article-title">
                      ${escapeHtml(a.title_de)}
                      ${a.title_zh ? `<span class="muted" style="font-weight:400;margin-left:8px;">${escapeHtml(a.title_zh)}</span>` : ''}
                    </span>
                    <span class="article-meta muted">
                      ${escapeHtml(modeLabel)} · ${plan.domain_label ? `${escapeHtml(plan.domain_label)} · ${escapeHtml(plan.text_type_label || plan.text_type || '')}` : escapeHtml(a.topic || '综合')}
                      · ${escapeHtml(a.target_cefr)} · ${a.word_count} 词 · ${a.created_at.slice(0, 10)}
                    </span>
                  </span>
                  <span class="article-side">
                    <span class="gender-badge ${a.read_status === 'completed' ? 'gender-das' : 'gender-der'}">
                      ${a.read_status === 'completed' ? '已完成结算' : '待读'}
                    </span>
                    <span class="btn btn-sm article-open-btn">打开</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  function renderKlexikonModal() {
    if (!klexPreviewKey) return '';
    const item = storeCatalog.find((entry) => entry.key === klexPreviewKey);
    if (!item) return '';
    const busy = Boolean(klexImporting && klexImporting.key === item.key);
    const withExercises = Boolean(klexImporting?.withExercises);
    return `
      <div class="modal-backdrop" id="klex-modal-backdrop">
        <div class="modal-panel dialog dialog-panel" role="dialog" aria-modal="true" aria-busy="${busy}" aria-labelledby="klex-modal-title" tabindex="-1">
          <div class="dialog-header">
            <div>
              <div class="eyebrow">Klexikon 原文 · ${escapeHtml(item.domain_label || '')}</div>
              <h2 class="dialog-title-de" id="klex-modal-title">${escapeHtml(item.title_de)}</h2>
              <div class="dialog-title-zh">${escapeHtml(item.title_zh || '')}</div>
            </div>
            <button type="button" class="icon-btn" id="btn-klex-close" aria-label="关闭" ${busy ? 'disabled' : ''}>×</button>
          </div>
          <div class="dialog-body">
            <div class="dialog-meta">
              <span class="meta-chip">${escapeHtml(item.level_hint || 'A2–B1')}</span>
              <span class="meta-chip">${item.word_count || 0} 词</span>
              <span class="meta-chip">${escapeHtml(item.domain_label || '')}</span>
              ${item.imported ? `<span class="meta-chip success">${item.read_status === 'completed' ? '已读' : '已在你的文章中'}</span>` : ''}
            </div>
            <blockquote class="klex-excerpt">${escapeHtml(item.excerpt || '')}</blockquote>
            ${busy ? `
              <div class="modal-loading" role="status">
                <div class="loading-track"><div class="loading-bar"></div></div>
                <div class="modal-loading-title">${withExercises ? '正在导入原文并生成练习…' : '正在导入原文…'}</div>
                <p class="muted small">${withExercises
                  ? '通常需要 10–20 秒：会生成阅读理解、词性和搭配练习以及一道两句翻译；完成后会自动打开文章。'
                  : '马上就好，导入后可以直接开始阅读。'}</p>
              </div>
            ` : `
              ${klexError ? `<div class="inline-error" role="alert">${escapeHtml(klexError)}</div>` : ''}
              ${item.imported ? `
                <div class="dialog-actions">
                  <button type="button" class="btn btn-primary btn-lg" id="btn-klex-continue">继续阅读 →</button>
                  <button type="button" class="btn" id="btn-klex-cancel">关闭</button>
                </div>
              ` : `
                <div class="dialog-actions">
                  <button type="button" class="btn btn-primary btn-lg" id="btn-klex-start-exercises">AI 出题并开始阅读</button>
                  <button type="button" class="btn" id="btn-klex-start-read">只读原文（立即）</button>
                  <button type="button" class="btn btn-ghost" id="btn-klex-cancel">取消</button>
                </div>
                <p class="field-hint">AI 出题会消耗一次 DeepSeek 调用，约 10–20 秒；练习与文章会一起保存，之后可以在阅读页反复重做。</p>
              `}
            `}
            <div class="dialog-source">
              原文来自 Klexikon，许可 ${escapeHtml(item.license || 'CC-BY-SA-4.0')} · 署名：${escapeHtml(item.attribution || item.title_de)}
              ${item.source_url ? ` · <a href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener">查看原始页面</a>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderMapModal() {
    if (!mapModalOpen) return '';
    const map = getExposureMap();
    const types = map.text_types || [];
    const domains = map.domains || [];
    if (!types.length || !domains.length) return '';
    const cellByKey = new Map((map.cells || []).map((cell) => [`${cell.domain}::${cell.text_type}`, cell]));
    return `
      <div class="modal-backdrop" id="map-modal-backdrop">
        <div class="modal-panel dialog dialog-panel map-dialog" role="dialog" aria-modal="true" aria-labelledby="map-modal-title" tabindex="-1">
          <div class="dialog-header">
            <div>
              <div class="eyebrow">语境曝光地图</div>
              <h2 class="dialog-title-de" id="map-modal-title">议题 × 体裁</h2>
              <div class="dialog-title-zh">已解锁 ${map.unlocked_cells ?? 0} / ${map.total_cells ?? 0} 格</div>
            </div>
            <button type="button" class="icon-btn" id="btn-map-close" aria-label="关闭">×</button>
          </div>
          <div class="dialog-body">
            <p class="muted small">完成阅读并结算后点亮一个格子。点击任意格子，会把它设为下一篇 AI 文章的方向。旧版文章没有蓝图记录，不计入这张地图。</p>
            <div class="map-grid-wrap">
              <div class="map-grid" style="grid-template-columns: minmax(104px, 1.1fr) repeat(${types.length}, minmax(64px, 1fr));">
                <div></div>
                ${types.map((t) => `<div class="map-col-title">${escapeHtml(t.label)}</div>`).join('')}
                ${domains.map((d) => `
                  <div class="map-row-label">${escapeHtml(d.label)}</div>
                  ${types.map((t) => {
                    const cell = cellByKey.get(`${d.key}::${t.key}`) || { completed: 0, pending: 0 };
                    const cls = ['map-cell'];
                    if (cell.completed > 0) cls.push('unlocked');
                    else if (cell.pending > 0) cls.push('pending');
                    const symbol = cell.completed > 0 ? `✓ ${cell.completed}` : cell.pending > 0 ? `… ${cell.pending}` : '+';
                    const title = `${d.label} · ${t.label}：已完成 ${cell.completed || 0} 篇，待完成 ${cell.pending || 0} 篇`;
                    return `<button type="button" class="${cls.join(' ')}" data-map-domain="${escapeHtml(d.key)}" data-map-type="${escapeHtml(t.key)}" data-map-name="${escapeHtml(`${d.label} · ${t.label}`)}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${symbol}</button>`;
                  }).join('')}
                `).join('')}
              </div>
            </div>
            <div class="exposure-legend">
              <span><i class="exp-dot unlocked"></i>已解锁</span>
              <span><i class="exp-dot pending"></i>进行中</span>
              <span><i class="exp-dot"></i>未覆盖</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function render(dashboard) {
    if (!dashboard) return `<div class="container"><div class="card">加载学习数据中…</div></div>`;
    storeDashboard = dashboard;
    storeNextPlan = dashboard.next_plan || null;
    storeCatalog = sortKlexikonCatalog(dashboard.klexikon_catalog || []);
    const plan = getEffectivePlan();
    const modalOpen = Boolean(klexPreviewKey || mapModalOpen);
    const tabs = [
      { key: 'ai', label: 'AI 定制阅读' },
      { key: 'klexikon', label: 'Klexikon 真实阅读', badge: storeCatalog.length },
      { key: 'import', label: '粘贴自己的文本' },
    ];
    return `
      <div class="container dashboard">
        <div class="dashboard-content" ${modalOpen ? 'inert' : ''}>
          <h1 class="sr-only">学习台</h1>
          ${renderStats(dashboard)}
          <div class="home-grid">
            <section class="card home-primary" id="gen-card">
              <div class="source-tabs" role="tablist" aria-label="选择阅读来源">
                ${tabs.map((tab) => `
                  <button type="button" role="tab" aria-selected="${activeTab === tab.key}" class="source-tab ${activeTab === tab.key ? 'active' : ''}" data-source-tab="${tab.key}">
                    ${escapeHtml(tab.label)}${tab.badge ? `<span class="tab-badge">${tab.badge}</span>` : ''}
                  </button>
                `).join('')}
              </div>
              ${activeTab === 'ai' ? renderAiTab(dashboard, plan) : ''}
              ${activeTab === 'klexikon' ? renderKlexikonTab() : ''}
              ${activeTab === 'import' ? renderImportTab() : ''}
            </section>
            ${renderSidePanel(dashboard)}
          </div>
          ${renderRecentArticles(dashboard.recent_articles || [])}
        </div>
        ${renderKlexikonModal()}
        ${renderMapModal()}
      </div>
    `;
  }

  function applyKlexikonFilters(root) {
    const cards = Array.from(root.querySelectorAll('[data-klex-card]'));
    const query = klexQuery.trim().toLowerCase();
    let matched = 0;
    let shown = 0;
    for (const card of cards) {
      const domainOk = !klexDomain || card.getAttribute('data-domain') === klexDomain;
      const queryOk = !query || (card.getAttribute('data-search') || '').includes(query);
      if (!domainOk || !queryOk) {
        card.hidden = true;
        continue;
      }
      matched += 1;
      if (shown < klexVisibleCount) {
        card.hidden = false;
        shown += 1;
      } else {
        card.hidden = true;
      }
    }
    const countEl = root.querySelector('#klex-result-count');
    if (countEl) countEl.textContent = matched ? `找到 ${matched} 篇 · 当前显示 ${shown} 篇` : '没有找到匹配的文章';
    const moreEl = root.querySelector('#btn-klex-more');
    if (moreEl) moreEl.hidden = matched <= shown;
    const emptyEl = root.querySelector('#klex-empty');
    if (emptyEl) emptyEl.hidden = matched > 0;
  }

  function bind(root, rerender) {
    rerenderView = rerender;

    async function startKlexikonImport(withExercises) {
      const item = storeCatalog.find((entry) => entry.key === klexPreviewKey);
      if (!item || klexImporting) return;
      klexImporting = { key: item.key, withExercises };
      klexError = '';
      rerender();
      try {
        const res = await api.importKlexikon(item.key, withExercises);
        klexImporting = null;
        klexPreviewKey = null;
        showToast(res.existing ? '已打开归档中的文章' : (withExercises ? '文章和练习已准备好' : '原文已导入'));
        await onRefresh();
        onOpenArticle(res.article);
      } catch (err) {
        klexImporting = null;
        klexError = err.message || '导入失败，请稍后再试';
        showToast(klexError, true);
        rerender();
      }
    }

    async function triggerGenerate(mode, overridePlan = null) {
      generating = true;
      genMode = mode;
      activeTab = 'ai';
      rerender();
      try {
        let payload;
        if (overridePlan) {
          payload = {
            topic: overridePlan.requested_topic || '',
            domain: overridePlan.domain || '',
            text_type: mode === 'stubborn_story' ? '' : (overridePlan.text_type || ''),
            scene_key: overridePlan.scene_key || '',
            word_count_target: genWordCount,
            mode,
          };
        } else {
          payload = { ...getEffectiveRequest(), mode };
          if (mode === 'stubborn_story') payload.text_type = '';
        }
        const res = await api.generateArticle(payload);
        if (res.generation_notes?.retry_used) showToast('已自动避开重复内容');
        showToast('文章生成完成');
        await onRefresh();
        onOpenArticle(res.article);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        generating = false;
        rerender();
      }
    }

    root.querySelectorAll('[data-source-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        activeTab = el.getAttribute('data-source-tab') || 'ai';
        rerender();
      });
    });

    // AI tab
    root.querySelector('#inp-gen-topic')?.addEventListener('input', (e) => {
      genTopic = e.target.value;
      updatePlanPreviewDom(root);
    });
    root.querySelector('#sel-gen-len')?.addEventListener('change', (e) => {
      genWordCount = Number(e.target.value);
      rerender();
    });
    root.querySelector('#sel-gen-type')?.addEventListener('change', (e) => {
      genTextType = e.target.value;
      genSceneKey = '';
      rerender();
    });
    root.querySelectorAll('[data-gen-domain]').forEach((el) => {
      el.addEventListener('click', () => {
        genDomain = el.getAttribute('data-gen-domain') || '';
        genSceneKey = '';
        rerender();
      });
    });
    root.querySelector('#ai-advanced')?.addEventListener('toggle', (e) => {
      advancedOpen = Boolean(e.target.open);
    });
    root.querySelector('#btn-ai-plan-reset')?.addEventListener('click', async () => {
      const hasOverride = Boolean(genTopic || genDomain || genTextType || genSceneKey);
      if (hasOverride) {
        genTopic = '';
        genDomain = '';
        genTextType = '';
        genSceneKey = '';
        rerender();
        showToast('已恢复系统推荐');
      } else {
        await onRefresh();
        showToast('已换一个规划');
      }
    });
    root.querySelector('#btn-gen-standard')?.addEventListener('click', () => triggerGenerate('standard'));
    root.querySelector('#btn-gen-stubborn')?.addEventListener('click', () => triggerGenerate('stubborn_story'));
    root.querySelector('#btn-use-next-plan')?.addEventListener('click', () => {
      if (storeNextPlan) triggerGenerate('standard', storeNextPlan);
    });

    // Context map modal
    root.querySelector('#btn-open-map')?.addEventListener('click', () => {
      mapModalOpen = true;
      klexPreviewKey = null;
      klexError = '';
      rerender();
    });

    // Klexikon library: search/filter/load more
    if (activeTab === 'klexikon') applyKlexikonFilters(root);
    root.querySelector('#inp-klex-search')?.addEventListener('input', (e) => {
      klexQuery = e.target.value;
      klexVisibleCount = 12;
      applyKlexikonFilters(root);
    });
    root.querySelectorAll('[data-klex-filter]').forEach((el) => {
      el.addEventListener('click', () => {
        klexDomain = el.getAttribute('data-klex-filter') || '';
        klexVisibleCount = 12;
        root.querySelectorAll('[data-klex-filter]').forEach((btn) => {
          btn.classList.toggle('selected', (btn.getAttribute('data-klex-filter') || '') === klexDomain);
        });
        applyKlexikonFilters(root);
      });
    });
    root.querySelector('#btn-klex-more')?.addEventListener('click', () => {
      klexVisibleCount += 12;
      applyKlexikonFilters(root);
    });
    root.querySelectorAll('[data-klex-card]').forEach((el) => {
      el.addEventListener('click', async () => {
        const importedId = Number(el.getAttribute('data-imported-id') || 0);
        const key = el.getAttribute('data-klex-key');
        if (importedId) {
          try {
            const res = await api.getArticle(importedId);
            onOpenArticle(res.article);
          } catch (err) {
            showToast(err.message, true);
          }
          return;
        }
        if (!key) return;
        klexPreviewKey = key;
        klexError = '';
        rerender();
      });
    });

    // Klexikon preview dialog
    const closeKlex = () => {
      if (klexImporting) return;
      klexPreviewKey = null;
      klexError = '';
      rerender();
    };
    root.querySelector('#btn-klex-close')?.addEventListener('click', closeKlex);
    root.querySelector('#btn-klex-cancel')?.addEventListener('click', closeKlex);
    root.querySelector('#klex-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeKlex();
    });
    root.querySelector('#btn-klex-start-exercises')?.addEventListener('click', () => startKlexikonImport(true));
    root.querySelector('#btn-klex-start-read')?.addEventListener('click', () => startKlexikonImport(false));
    root.querySelector('#btn-klex-continue')?.addEventListener('click', async () => {
      const item = storeCatalog.find((entry) => entry.key === klexPreviewKey);
      if (!item?.imported_id) return;
      try {
        const res = await api.getArticle(item.imported_id);
        klexPreviewKey = null;
        onOpenArticle(res.article);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Map dialog
    const closeMap = () => {
      mapModalOpen = false;
      rerender();
    };
    root.querySelector('#btn-map-close')?.addEventListener('click', closeMap);
    root.querySelector('#map-modal-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeMap();
    });
    root.querySelectorAll('#map-modal-backdrop [data-map-domain]').forEach((el) => {
      el.addEventListener('click', () => {
        genDomain = el.getAttribute('data-map-domain') || '';
        genTextType = el.getAttribute('data-map-type') || '';
        genSceneKey = '';
        genTopic = '';
        activeTab = 'ai';
        mapModalOpen = false;
        const name = el.getAttribute('data-map-name') || '这个语境';
        rerender();
        showToast(`已选择 ${name}，点击“开始生成”即可`);
        requestAnimationFrame(() => root.querySelector('#gen-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      });
    });

    // External text import
    root.querySelector('#inp-import-title')?.addEventListener('input', (e) => { importTitle = e.target.value; });
    root.querySelector('#inp-import-text')?.addEventListener('input', (e) => { importText = e.target.value; });
    root.querySelector('#btn-import-text')?.addEventListener('click', async () => {
      if (!importText.trim()) return showToast('请先粘贴德语正文', true);
      importing = true;
      rerender();
      try {
        const res = await api.importArticle({ title_de: importTitle, text_de: importText });
        importTitle = '';
        importText = '';
        showToast('外部文章导入成功');
        await onRefresh();
        onOpenArticle(res.article);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        importing = false;
        rerender();
      }
    });

    // Recent article rows
    root.querySelectorAll('[data-open-article]').forEach((el) => {
      el.addEventListener('click', async () => {
        const id = Number(el.getAttribute('data-open-article'));
        try {
          const res = await api.getArticle(id);
          onOpenArticle(res.article);
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    if (klexPreviewKey || mapModalOpen) {
      requestAnimationFrame(() => root.querySelector('.dialog-panel')?.focus());
    }
  }

  return { render, bind };
}
