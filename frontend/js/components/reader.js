import { api } from '../api.js';
import { escapeHtml, genderBadgeHtml, showToast } from '../state.js';

export function createReaderController({ onBack, onRefreshDashboard }) {
  let currentArticleId = null;
  let currentArticleRef = null;
  let studyMode = true;
  let showGenderDots = true;
  let showTranslation = false;

  // Session tracking
  let activeTokenKey = null; // `${paraId}:${tokIdx}`
  let partnerTokenKey = null;
  let sessionClickedLemmas = new Set();
  let inspecting = false;
  let inspectedData = null;

  // Chunk 2-click capture mode
  let chunkMode = false;
  let chunkStart = null; // { paraId, tokIdx, sentence }
  let chunkDraft = null; // { phrase, sentence, meaning_zh }

  // Exercises state
  let comprehensionAnswers = {}; // idx -> picked option string
  let genderAnswers = {}; // idx -> picked string
  let collocationAnswers = {}; // idx -> picked string
  let translationInputs = {}; // task item id -> German answer
  let translationFeedback = null;
  let showTranslationReference = false;
  let gradingTranslation = false;
  let generatingExercises = false;
  let sentenceTargetLemma = '';
  let sentenceInput = '';
  let sentenceFeedback = null;
  let gradingSentence = false;

  // Pronunciation state
  let pronunciationState = null; // { lemma, loading, data, error }
  let pronunciationRequestId = 0;
  let audioPlayer = null;
  let autoPronounce = true;
  try {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      autoPronounce = localStorage.getItem('deutsch_auto_pronounce') !== '0';
    }
  } catch {
    autoPronounce = true;
  }

  // Settlement state
  let userRating = 'just_right';
  let settling = false;
  let settlementResult = null;

  function stopAudio() {
    if (!audioPlayer) return;
    try {
      audioPlayer.pause();
      audioPlayer.currentTime = 0;
    } catch {
      // noop
    }
  }

  function playPronunciation(pronunciation, { silent = false } = {}) {
    if (!pronunciation?.available || !pronunciation.audio_url) {
      if (!silent) showToast('没有可播放的真人录音', true);
      return;
    }
    try {
      stopAudio();
      const audio = new Audio(pronunciation.audio_url);
      audioPlayer = audio;
      const playPromise = audio.play();
      if (playPromise?.catch) {
        playPromise.catch(() => {
          if (!silent) showToast('播放失败：请检查网络，或再点一次播放按钮', true);
        });
      }
    } catch {
      if (!silent) showToast('播放失败，请稍后再试', true);
    }
  }

  function resetForArticle(article) {
    if (!article || (currentArticleId === article.id && currentArticleRef === article)) return;
    currentArticleId = article.id;
    currentArticleRef = article;
    activeTokenKey = null;
    partnerTokenKey = null;
    sessionClickedLemmas = new Set();
    inspectedData = null;
    pronunciationState = null;
    pronunciationRequestId += 1;
    stopAudio();
    chunkMode = false;
    chunkStart = null;
    chunkDraft = null;
    comprehensionAnswers = {};
    genderAnswers = {};
    collocationAnswers = {};
    translationInputs = {};
    translationFeedback = null;
    showTranslationReference = false;
    gradingTranslation = false;
    generatingExercises = false;
    const firstVocab = Object.keys(article.vocab_in_context || {})[0] || '';
    sentenceTargetLemma = firstVocab;
    sentenceInput = '';
    sentenceFeedback = null;
    userRating = 'just_right';
    settlementResult = article.settlement_summary || null;
  }

  function render(article) {
    if (!article) {
      return `<div class="container"><div class="card">请先从学习台选择或生成一篇文章。</div></div>`;
    }
    resetForArticle(article);

    const comprehensionQuestions = article.exercises?.reading_comprehension || [];
    const genderDrills = article.exercises?.gender_drills || [];
    const collocationClozes = article.exercises?.collocation_clozes || [];
    const translationTask = article.exercises?.translation_task || null;
    const vocabEntries = Object.entries(article.vocab_in_context || {});
    const hasTranslation = (article.paragraphs || []).some((p) => String(p.text_zh || '').trim());
    const plan = article.content_plan && typeof article.content_plan === 'object' ? article.content_plan : {};
    const planLabel = [plan.domain_label || plan.domain, plan.text_type_label || plan.text_type].filter(Boolean).join(' · ');
    const stepComp = comprehensionQuestions.length ? 1 : 0;
    const stepGender = genderDrills.length ? (comprehensionQuestions.length ? 2 : 1) : 0;
    const stepCloze = collocationClozes.length ? (stepGender || stepComp || 0) + 1 : 0;
    const stepTranslation = translationTask ? Math.max(stepComp, stepGender, stepCloze) + 1 : 0;
    const stepSentence = vocabEntries.length ? Math.max(stepComp, stepGender, stepCloze, stepTranslation) + 1 : 0;
    const hasMissingModernExercises = !comprehensionQuestions.length || !translationTask;

    return `
      <div class="container">
        <div class="reader-toolbar">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="btn-back-dash">← 返回学习台</button>
            <span class="gender-badge gender-der">${escapeHtml(article.target_cefr)}</span>
            <span class="muted">${planLabel ? escapeHtml(planLabel) : escapeHtml(article.topic || '综合阅读')} · ${article.word_count} 词</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="btn btn-sm ${studyMode ? 'btn-primary' : ''}" id="btn-toggle-study">
              ${studyMode ? '辅助标注：开' : '纯净阅读模式'}
            </button>
            <button type="button" class="btn btn-sm ${showGenderDots ? 'btn-primary' : ''}" id="btn-toggle-dots">
              词性色点 ${showGenderDots ? '开' : '关'}
            </button>
            <button type="button" class="btn btn-sm ${autoPronounce ? 'btn-primary' : ''}" id="btn-toggle-autoplay">
              点词读音 ${autoPronounce ? '开' : '关'}
            </button>
            <button type="button" class="btn btn-sm ${chunkMode ? 'btn-primary' : ''}" id="btn-toggle-chunk">
              ${chunkMode ? '取消词块连选' : '＋ 划存搭配词块'}
            </button>
          </div>
        </div>

        ${planLabel || plan.scene_zh ? `
          <div class="plan-bar">
            <span class="plan-tag">${escapeHtml(planLabel || '语境蓝图')}</span>
            ${plan.scene_zh ? `<span class="plan-scene">${escapeHtml(plan.scene_zh)}</span>` : ''}
            ${plan.register ? `<span class="muted">语域：${escapeHtml(plan.register)}</span>` : ''}
          </div>
        ` : ''}

        ${(plan.source === 'klexikon' || article.mode === 'klexikon') ? `
          <div class="banner-info" style="margin-bottom:14px;">
            <strong>Klexikon 真实原文</strong> · ${escapeHtml(plan.license || 'CC-BY-SA-4.0')} · 署名：${escapeHtml(plan.attribution || '')}
            ${plan.source_url ? ` · <a href="${escapeHtml(plan.source_url)}" target="_blank" rel="noopener">查看来源</a>` : ''}
          </div>
        ` : ''}

        ${chunkMode ? `
          <div class="banner-info" style="margin-bottom:14px;">
            <strong>词块连选模式：</strong>${chunkStart ? '请点击同段落中的<strong>结束词</strong>完成词块截取。' : '请先点击短语的<strong>起始词</strong>（例如 <i>auf keinen Fall</i> 的 <i>auf</i>）。'}
          </div>
        ` : ''}

        ${chunkDraft ? `
          <div class="card" style="margin-bottom:16px;border-color:var(--chunk-color);">
            <div style="font-weight:700;margin-bottom:8px;">保存搭配词块：<span style="color:var(--chunk-color);">${escapeHtml(chunkDraft.phrase)}</span></div>
            <div style="display:flex;gap:10px;align-items:center;">
              <input type="text" id="inp-chunk-meaning" value="${escapeHtml(chunkDraft.meaning_zh)}" placeholder="输入该搭配的中文释义（如：绝对不）" />
              <button type="button" class="btn btn-primary btn-sm" id="btn-save-chunk">保存进词库</button>
              <button type="button" class="btn btn-sm" id="btn-cancel-chunk">取消</button>
            </div>
          </div>
        ` : ''}

        <div class="reader-layout">
          <div>
            <div class="card">
              <h1 style="margin:0 0 6px;font-family:Georgia,serif;font-size:1.55rem;">${escapeHtml(article.title_de)}</h1>
              ${article.title_zh ? `<div class="muted" style="margin-bottom:16px;">${escapeHtml(article.title_zh)}</div>` : '<div style="margin-bottom:14px;"></div>'}

              <div class="reader-article ${studyMode ? 'study-mode' : ''} ${showGenderDots ? 'show-gender-dots' : ''}">
                ${(article.paragraphs || []).map((p) => `
                  <p class="${p.speaker ? 'dialogue-line' : ''}">
                    ${p.speaker ? `<span class="speaker-badge">${escapeHtml(p.speaker)}</span>` : ''}
                    ${(p.tokens || []).map((tok) => {
                      if (!tok.is_word) return escapeHtml(tok.text);
                      const key = `${p.id}:${tok.idx}`;
                      const classes = ['tok-word'];
                      if (tok.familiarity) classes.push(`fam-${tok.familiarity}`);
                      if (tok.is_target) classes.push('is-target');
                      if (tok.is_new_target) classes.push('is-new-target');
                      if (activeTokenKey === key) classes.push('active-tok');
                      if (partnerTokenKey === key) classes.push('partner-tok');
                      if (tok.lemma_id && sessionClickedLemmas.has(tok.lemma_id)) classes.push('clicked-session');
                      if (chunkStart && chunkStart.paraId === p.id && chunkStart.tokIdx === tok.idx) classes.push('chunk-pending');

                      return `<span class="${classes.join(' ')}"
                        data-para="${p.id}"
                        data-idx="${tok.idx}"
                        data-surface="${escapeHtml(tok.text)}"
                        data-lemma="${escapeHtml(tok.lemma_id || '')}"
                        data-partner="${tok.partner_idx ?? ''}"
                        data-gender="${escapeHtml(tok.gender || '')}"
                        data-sent="${escapeHtml(tok.sentence_text || p.text_de)}"
                      >${escapeHtml(tok.text)}</span>`;
                    }).join('')}
                  </p>
                `).join('')}
              </div>

              <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap;align-items:center;">
                ${hasTranslation ? `
                  <button type="button" class="btn btn-sm" id="btn-toggle-trans">
                    ${showTranslation ? '隐藏中文对照' : '查看中文对照'}
                  </button>
                ` : `<span class="muted">原文直读 · 点击任意生词查看语境释义</span>`}
                <span class="muted" style="align-self:center;">
                  图例：虚线下划线 = 本篇复习词 · 浅橙底 = 新词 · 底部蓝红绿点 = der/die/das
                </span>
              </div>

              ${showTranslation && hasTranslation ? `
                <div style="margin-top:14px;padding:14px;background:#fcfbf8;border-radius:10px;border:1px solid var(--border);font-size:0.95rem;">
                  ${(article.paragraphs || []).map((p) => `<p style="margin:0 0 8px;">${escapeHtml(p.text_zh || '')}</p>`).join('')}
                </div>
              ` : ''}
            </div>

            ${(article.memory_anchors || []).length ? `
              <div class="card" style="margin-top:16px;border-left:4px solid #d1384f;">
                <h3 class="card-title">顽固词画面记忆锚点</h3>
                ${article.memory_anchors.map((m) => `
                  <div style="margin-bottom:8px;">
                    <strong>${escapeHtml(m.lemma)}：</strong>
                    <span class="muted">${escapeHtml(m.anchor_zh)}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}

            ${(article.micro_grammar_notes || []).length ? `
              <div class="card" style="margin-top:16px;">
                <h3 class="card-title">辅助微语法点拨（精简版）</h3>
                ${article.micro_grammar_notes.map((g) => `
                  <div class="drill-card">
                    <div style="font-weight:700;color:var(--accent);">${escapeHtml(g.title)}</div>
                    <div style="font-family:Georgia,serif;margin:4px 0;">「${escapeHtml(g.example_from_text)}」</div>
                    <div class="muted">${escapeHtml(g.explanation_zh)}</div>
                  </div>
                `).join('')}
              </div>
            ` : ''}

            <!-- Post-reading exercises -->
            <div class="card" style="margin-top:16px;">
              <h3 class="card-title">
                <span>读后练习（理解 → 词汇 → 两句翻译）</span>
                ${hasMissingModernExercises ? `
                  <button type="button" class="btn btn-sm" id="btn-generate-exercises" ${generatingExercises ? 'disabled' : ''}>
                    ${generatingExercises ? '正在出题…' : '生成练习'}
                  </button>
                ` : ''}
              </h3>

              ${hasMissingModernExercises ? `
                <div class="banner-note">
                  这篇文章还没有配套练习。点击右上角“生成练习”，让 AI 根据正文生成阅读理解、词性/搭配题和一道两句翻译。
                </div>
              ` : ''}

              ${comprehensionQuestions.length ? `
                <div style="margin-bottom:14px;">
                  <div style="font-weight:600;margin-bottom:8px;">${stepComp}. 阅读理解</div>
                  ${comprehensionQuestions.map((q, idx) => {
                    const picked = comprehensionAnswers[idx];
                    const isDone = picked !== undefined;
                    const correctOption = (q.options || [])[q.answer_index];
                    const typeLabels = { detail: '细节', main_idea: '主旨', inference: '推断', speaker_intent: '说话人意图' };
                    return `
                      <div class="drill-card">
                        <div style="font-weight:600;">
                          ${idx + 1}. ${escapeHtml(q.question_zh)}
                          ${q.type ? `<span class="chip" style="margin-left:6px;cursor:default;">${escapeHtml(typeLabels[q.type] || q.type)}</span>` : ''}
                        </div>
                        <div class="option-row">
                          ${(q.options || []).map((opt) => {
                            let cls = 'option-btn';
                            if (isDone) {
                              if (opt === correctOption) cls += ' correct';
                              else if (opt === picked) cls += ' wrong';
                            }
                            return `<button type="button" class="${cls}" data-comp="${idx}" data-compval="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`;
                          }).join('')}
                        </div>
                        ${isDone ? `
                          <div class="muted" style="margin-top:6px;">
                            ${picked === correctOption ? '✅ 理解正确！' : `❌ 正确答案：<strong>${escapeHtml(correctOption || '')}</strong>。`}
                            ${escapeHtml(q.explanation_zh || '')}
                          </div>
                          ${q.evidence_sentence_de ? `<div class="muted" style="margin-top:4px;">原文依据：「${escapeHtml(q.evidence_sentence_de)}」</div>` : ''}
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}

              ${genderDrills.length ? `
                <div style="margin-bottom:14px;">
                  <div style="font-weight:600;margin-bottom:8px;">${stepGender}. 冠词快选（der / die / das）</div>
                  ${genderDrills.map((d, idx) => {
                    const picked = genderAnswers[idx];
                    const isDone = picked !== undefined;
                    return `
                      <div class="drill-card">
                        <div>
                          <strong>${escapeHtml(d.context_hint_de || `___ ${d.lemma}`)}</strong>
                          <span class="muted" style="margin-left:8px;">(${escapeHtml(d.meaning_zh || d.lemma)})</span>
                        </div>
                        <div class="option-row">
                          ${['der', 'die', 'das'].map((art) => {
                            let cls = 'option-btn';
                            if (isDone) {
                              if (art === d.answer) cls += ' correct';
                              else if (art === picked) cls += ' wrong';
                            }
                            return `<button type="button" class="${cls}" data-gdrill="${idx}" data-gval="${art}">${art}</button>`;
                          }).join('')}
                        </div>
                        ${isDone ? `
                          <div class="muted" style="margin-top:6px;">
                            ${picked === d.answer ? '✅ 正确！' : `❌ 应为 <strong>${escapeHtml(d.answer)} ${escapeHtml(d.lemma)}</strong>。`}
                            ${escapeHtml(d.explanation_zh || '')}
                          </div>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}

              ${collocationClozes.length ? `
                <div style="margin-bottom:14px;">
                  <div style="font-weight:600;margin-bottom:8px;">${stepCloze}. 固定搭配与格位填空</div>
                  ${collocationClozes.map((c, idx) => {
                    const picked = collocationAnswers[idx];
                    const isDone = picked !== undefined;
                    return `
                      <div class="drill-card">
                        <div style="font-family:Georgia,serif;">${escapeHtml(c.question_de)}</div>
                        <div class="option-row">
                          ${(c.options || []).map((opt) => {
                            let cls = 'option-btn';
                            if (isDone) {
                              if (opt === c.answer) cls += ' correct';
                              else if (opt === picked) cls += ' wrong';
                            }
                            return `<button type="button" class="${cls}" data-cdrill="${idx}" data-cval="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`;
                          }).join('')}
                        </div>
                        ${isDone ? `
                          <div class="muted" style="margin-top:6px;">
                            ${picked === c.answer ? '✅ 搭配准确！' : `❌ 正确答案：<strong>${escapeHtml(c.answer)}</strong>。`}
                            ${escapeHtml(c.explanation_zh || '')}
                          </div>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}

              ${translationTask ? `
                <div style="margin-bottom:14px;">
                  <div style="font-weight:600;margin-bottom:8px;">${stepTranslation}. 两句翻译（中译德）</div>
                  <div class="drill-card">
                    <div class="muted" style="margin-bottom:8px;">
                      <strong>场景：</strong>${escapeHtml(translationTask.scene_zh || '与文章相关但独立的新场景')}
                      ${translationTask.instruction_zh ? `<div>${escapeHtml(translationTask.instruction_zh)}</div>` : ''}
                    </div>
                    ${(translationTask.items || []).map((item, idx) => {
                      const graded = translationFeedback?.items?.find((x) => Number(x.id) === Number(item.id));
                      const value = translationInputs[item.id] ?? '';
                      return `
                        <div style="margin-bottom:10px;">
                          <div style="font-weight:600;">${idx + 1}. ${escapeHtml(item.zh)}</div>
                          <input type="text" data-trans-input="${escapeHtml(item.id)}" value="${escapeHtml(value)}" placeholder="输入这句的德语翻译..." />
                          ${graded ? `
                            <div class="translation-feedback">
                              <div><strong>${graded.passed ? '✅ 通过' : '💡 还需要修改'}</strong> <span class="muted">${graded.score_1_to_5}/5</span></div>
                              <div>修正版：<strong>${escapeHtml(graded.corrected_sentence_de)}</strong></div>
                              <div class="muted">${escapeHtml(graded.feedback_zh || '')}</div>
                              ${(graded.error_tags || []).length ? `<div class="muted">错误标签：${graded.error_tags.map((t) => escapeHtml(t)).join('、')}</div>` : ''}
                              ${(graded.target_word_errors || []).length ? `<div class="muted">目标词问题：${graded.target_word_errors.map((t) => escapeHtml(t)).join('、')}</div>` : ''}
                            </div>
                          ` : ''}
                        </div>
                      `;
                    }).join('')}
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                      <button type="button" class="btn btn-primary btn-sm" id="btn-grade-translation" ${gradingTranslation ? 'disabled' : ''}>
                        ${gradingTranslation ? '批改中...' : '提交并批改两句'}
                      </button>
                      <button type="button" class="btn btn-sm" id="btn-toggle-translation-ref">
                        ${showTranslationReference ? '隐藏参考答案' : '查看参考答案'}
                      </button>
                    </div>
                    ${showTranslationReference ? `
                      <div class="banner-info" style="margin-top:10px;">
                        ${(translationTask.items || []).map((item) => `
                          <div><strong>${item.id}.</strong> ${escapeHtml(item.reference_de)} ${item.focus_zh ? `<span class="muted">（${escapeHtml(item.focus_zh)}）</span>` : ''}</div>
                        `).join('')}
                      </div>
                    ` : ''}
                    ${translationFeedback?.overall_feedback_zh ? `<div class="banner-info" style="margin-top:8px;"><strong>总评：</strong>${escapeHtml(translationFeedback.overall_feedback_zh)}</div>` : ''}
                  </div>
                </div>
              ` : ''}

              ${vocabEntries.length ? `
                <div style="margin-bottom:14px;">
                  <div style="font-weight:600;margin-bottom:8px;">${stepSentence}. 可选微造句（DeepSeek 私教批改）</div>
                  <div class="drill-card">
                    <div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
                      <select id="sel-sentence-target" style="max-width:260px;">
                        ${vocabEntries.map(([lid, info]) => `
                          <option value="${escapeHtml(lid)}" ${sentenceTargetLemma === lid ? 'selected' : ''}>
                            ${escapeHtml(info.lemma)} (${escapeHtml(info.meaning_in_context || '')})
                          </option>
                        `).join('')}
                      </select>
                      <span class="muted" style="align-self:center;">用该词或其搭配写一句德语</span>
                    </div>
                    <div style="display:flex;gap:8px;">
                      <input type="text" id="inp-sentence-practice" value="${escapeHtml(sentenceInput)}" placeholder="输入你的德语句子..." />
                      <button type="button" class="btn btn-primary btn-sm" id="btn-grade-sentence" ${gradingSentence ? 'disabled' : ''}>
                        ${gradingSentence ? '批改中...' : 'AI 批改'}
                      </button>
                    </div>
                    ${sentenceFeedback ? `
                      <div style="margin-top:10px;padding:10px 12px;background:#fff;border:1px solid var(--border);border-radius:8px;font-size:0.9rem;">
                        <div>
                          <strong>${sentenceFeedback.passed ? '✅ 表达过关' : '💡 建议调整'}</strong>
                          <span class="muted" style="margin-left:8px;">得分 ${sentenceFeedback.score_1_to_5}/5</span>
                        </div>
                        <div style="margin:4px 0;">修正版：<strong>${escapeHtml(sentenceFeedback.corrected_sentence_de)}</strong></div>
                        <div class="muted">${escapeHtml(sentenceFeedback.feedback_zh)}</div>
                        ${sentenceFeedback.native_upgrade_de ? `<div style="margin-top:4px;color:var(--accent);">地道升级：${escapeHtml(sentenceFeedback.native_upgrade_de)}</div>` : ''}
                      </div>
                    ` : ''}
                  </div>
                </div>
              ` : ''}

              <hr class="section-divider" />
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="muted">本篇体感难度：</span>
                  ${[
                    { id: 'too_hard', label: '偏难' },
                    { id: 'just_right', label: '刚好' },
                    { id: 'too_easy', label: '偏简单' },
                  ].map((r) => `
                    <button type="button" class="chip ${userRating === r.id ? 'selected' : ''}" data-urating="${r.id}">${r.label}</button>
                  `).join('')}
                </div>
                <button type="button" class="btn btn-primary" id="btn-complete-article" ${settling ? 'disabled' : ''}>
                  ${settling ? '正在更新记忆曲线...' : (article.read_status === 'completed' ? '重新结算记忆曲线' : '完成阅读并结算艾宾浩斯曲线')}
                </button>
              </div>

              ${settlementResult ? `
                <div class="banner-info" style="margin-top:14px;">
                  <strong>曲线结算完成！</strong>
                  本次共结算 <strong>${settlementResult.settled_count}</strong> 个词汇暴露（其中点击生疏 ${settlementResult.clicked_count} 个），
                  练习正确率 <strong>${Math.round((settlementResult.quiz_accuracy ?? 0) * 100)}%</strong>
                  ${typeof settlementResult.comprehension_accuracy === 'number' ? ` · 阅读理解 ${Math.round(settlementResult.comprehension_accuracy * 100)}%` : ''}
                  ${typeof settlementResult.translation_score_1_to_5 === 'number' ? ` · 翻译均分 ${settlementResult.translation_score_1_to_5}/5` : ''}
                  ，
                  当前等级：<strong>${escapeHtml(settlementResult.new_cefr_label)}</strong>
                  ${settlementResult.cefr_delta !== 0 ? `（分值变化 ${settlementResult.cefr_delta > 0 ? '+' : ''}${settlementResult.cefr_delta}）` : ''}。
                </div>
              ` : ''}
            </div>
          </div>

          <!-- Sticky Right Word Inspector -->
          <div class="card inspector-sticky">
            <h3 class="card-title">语境词卡 & 学习痕迹</h3>
            ${inspecting ? `<p class="muted">正在调用语境词典解析中...</p>` : renderInspector(inspectedData)}
          </div>
        </div>
      </div>
    `;
  }

  function renderPronunciation(entry) {
    const lemma = entry?.lemma;
    const state = pronunciationState && pronunciationState.lemma === lemma ? pronunciationState : null;
    if (!state) {
      return `
        <div class="pronunciation-row">
          <button type="button" class="btn btn-sm pronunciation-btn" id="btn-play-pronunciation">▶ 查找真人读音</button>
        </div>
      `;
    }
    if (state.loading) {
      return `<div class="pronunciation-row muted">正在查找真人读音…</div>`;
    }
    if (state.error) {
      return `
        <div class="pronunciation-row">
          <span class="muted">读音查找失败：${escapeHtml(state.error)}</span>
          <button type="button" class="btn btn-sm pronunciation-btn" id="btn-play-pronunciation">重试</button>
        </div>
      `;
    }
    const pronunciation = state.data;
    if (!pronunciation) return '';
    if (!pronunciation.available) {
      return `<div class="pronunciation-row muted">${escapeHtml(pronunciation.message_zh || '暂未找到真人录音')}</div>`;
    }
    const credit = [pronunciation.artist, pronunciation.license].filter(Boolean).join(' · ');
    const sourceUrl = pronunciation.file_page_url || pronunciation.source_url || '';
    return `
      <div class="pronunciation-box">
        <button type="button" class="btn btn-sm btn-primary pronunciation-btn" id="btn-play-pronunciation">▶ 播放真人读音</button>
        ${credit || sourceUrl ? `
          <div class="pronunciation-credit muted">
            ${credit ? escapeHtml(credit) : ''}
            ${credit && sourceUrl ? ' · ' : ''}
            ${sourceUrl ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener">来源与许可</a>` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderInspector(data) {
    if (!data) {
      return `
        <div class="muted" style="padding:18px 0;">
          <p style="margin-top:0;">点击左侧文章中的任意德语单词：</p>
          <ul style="padding-left:18px;margin:0;">
            <li>查看 <strong>der / die / das</strong> 词性、复数或动词三态</li>
            <li>查看在本句中的<strong>精确词义与语法角色</strong></li>
            <li>自动拆解德语长复合词 & 匹配词性后缀规律</li>
            <li>回顾你以前在哪些文章里见过它</li>
          </ul>
        </div>
      `;
    }
    const { entry, user_state, context_info, compound_info, gender_hint, history_logs } = data;
    const isWithdrawn = !sessionClickedLemmas.has(entry.lemma_id);

    return `
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;">
            ${genderBadgeHtml(entry.pos, entry.gender)}
            <span style="font-size:1.35rem;font-weight:700;">${escapeHtml(entry.lemma)}</span>
          </div>
          <span class="chip" style="cursor:default;">${escapeHtml(entry.cefr_level || 'A2')}</span>
        </div>

        ${renderPronunciation(entry)}

        ${entry.plural_or_forms ? `<div class="muted" style="margin-top:4px;">形态：${escapeHtml(entry.plural_or_forms)}</div>` : ''}

        <div style="margin:12px 0;font-size:1.05rem;font-weight:600;">
          ${escapeHtml(context_info?.meaning_in_context || entry.meaning_zh || '暂无释义')}
        </div>

        ${context_info?.grammar_note_in_sentence ? `
          <div class="banner-info" style="margin-bottom:10px;">
            <strong>本句作用：</strong>${escapeHtml(context_info.grammar_note_in_sentence)}
          </div>
        ` : ''}

        ${compound_info ? `
          <div class="banner-note" style="margin-bottom:10px;">
            ${escapeHtml(compound_info.explanation)}
          </div>
        ` : ''}

        ${gender_hint ? `
          <div style="font-size:0.86rem;color:var(--text-muted);margin-bottom:10px;">
            💡 词性规律：${escapeHtml(gender_hint)}
          </div>
        ` : ''}

        ${(context_info?.collocations || entry.collocations || []).length ? `
          <div style="margin:12px 0;">
            <div style="font-weight:600;font-size:0.9rem;margin-bottom:4px;">核心搭配与用法</div>
            <ul style="padding-left:18px;margin:0;font-size:0.88rem;">
              ${(context_info?.collocations?.length ? context_info.collocations : entry.collocations).map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
            </ul>
          </div>
        ` : ''}

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;">
          <button type="button" class="btn btn-sm" id="btn-withdraw-lookup">
            ${isWithdrawn ? '已撤回本次点查' : '其实我认识（撤回点查）'}
          </button>
          <button type="button" class="btn btn-sm" id="btn-toggle-stubborn">
            ${user_state?.is_stubborn ? '★ 已标为顽固词' : '☆ 标为顽固词'}
          </button>
        </div>

        <hr class="section-divider" />
        <div style="font-size:0.86rem;">
          <div style="font-weight:600;margin-bottom:6px;">
            我的学习痕迹（遇到 ${user_state?.exposure_count || 0} 次 · 点查 ${user_state?.lookup_count || 0} 次 · 遗忘 ${user_state?.lapses || 0} 次）
          </div>
          ${(history_logs || []).length === 0 ? `<div class="muted">这是你第一次记录该词的痕迹。</div>` : `
            <div>
              ${history_logs.slice(0, 5).map((log) => `
                <div class="timeline-item">
                  <div class="muted" style="font-size:0.78rem;">
                    ${log.created_at.slice(0, 10)} · ${escapeHtml(log.action_type)} ${log.title_de ? `· 《${escapeHtml(log.title_de)}》` : ''}
                  </div>
                  ${log.context_sentence ? `<div>${escapeHtml(log.context_sentence)}</div>` : ''}
                </div>
              `).join('')}
            </div>
          `}
        </div>
      </div>
    `;
  }

  function bind(root, article, rerender) {
    if (!article) return;

    root.querySelector('#btn-back-dash')?.addEventListener('click', () => {
      stopAudio();
      onBack();
    });
    root.querySelector('#btn-toggle-study')?.addEventListener('click', () => { studyMode = !studyMode; rerender(); });
    root.querySelector('#btn-toggle-dots')?.addEventListener('click', () => { showGenderDots = !showGenderDots; rerender(); });
    root.querySelector('#btn-toggle-autoplay')?.addEventListener('click', () => {
      autoPronounce = !autoPronounce;
      try {
        if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
          localStorage.setItem('deutsch_auto_pronounce', autoPronounce ? '1' : '0');
        }
      } catch {
        // ignore storage failures
      }
      if (!autoPronounce) stopAudio();
      rerender();
      showToast(autoPronounce ? '已开启点词真人读音' : '已关闭点词自动读音');
    });
    root.querySelector('#btn-toggle-trans')?.addEventListener('click', () => { showTranslation = !showTranslation; rerender(); });

    async function resolvePronunciation(lemma, { autoPlay = false } = {}) {
      if (!lemma) return;
      const requestId = ++pronunciationRequestId;
      pronunciationState = { lemma, loading: true, data: null, error: '' };
      rerender();
      try {
        const res = await api.getPronunciation(lemma);
        if (requestId !== pronunciationRequestId || inspectedData?.entry?.lemma !== lemma) return;
        const pronunciation = res.pronunciation || {
          available: false,
          term: lemma,
          reason: 'not_found',
          message_zh: '暂未找到真人录音',
        };
        pronunciationState = { lemma, loading: false, data: pronunciation, error: '' };
        rerender();
        if (autoPlay && autoPronounce && pronunciation.available) {
          playPronunciation(pronunciation, { silent: true });
        }
      } catch (err) {
        if (requestId !== pronunciationRequestId || inspectedData?.entry?.lemma !== lemma) return;
        pronunciationState = {
          lemma,
          loading: false,
          data: null,
          error: err.message || '请稍后再试',
        };
        rerender();
      }
    }
    root.querySelector('#btn-toggle-chunk')?.addEventListener('click', () => {
      chunkMode = !chunkMode;
      chunkStart = null;
      rerender();
    });

    root.querySelector('#inp-chunk-meaning')?.addEventListener('input', (e) => {
      if (chunkDraft) chunkDraft.meaning_zh = e.target.value;
    });
    root.querySelector('#btn-cancel-chunk')?.addEventListener('click', () => { chunkDraft = null; rerender(); });
    root.querySelector('#btn-save-chunk')?.addEventListener('click', async () => {
      if (!chunkDraft) return;
      try {
        await api.saveChunk({
          article_id: article.id,
          phrase: chunkDraft.phrase,
          meaning_zh: chunkDraft.meaning_zh || '语境搭配词块',
          sentence: chunkDraft.sentence,
          cefr_level: article.target_cefr?.slice(0, 2) || 'A2',
        });
        showToast(`已保存搭配词块「${chunkDraft.phrase}」`);
        chunkDraft = null;
        rerender();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Token click: either chunk 2-click capture or normal word inspect
    root.querySelectorAll('.tok-word').forEach((el) => {
      el.addEventListener('click', async () => {
        const paraId = Number(el.getAttribute('data-para'));
        const tokIdx = Number(el.getAttribute('data-idx'));
        const surface = el.getAttribute('data-surface');
        const lemmaId = el.getAttribute('data-lemma') || null;
        const partnerIdx = el.getAttribute('data-partner');
        const sentence = el.getAttribute('data-sent');

        if (chunkMode) {
          if (!chunkStart) {
            chunkStart = { paraId, tokIdx, sentence };
            rerender();
            return;
          }
          if (chunkStart.paraId !== paraId) {
            showToast('请在同一个段落内选择结束词', true);
            chunkStart = null;
            rerender();
            return;
          }
          const para = article.paragraphs.find((p) => p.id === paraId);
          const minIdx = Math.min(chunkStart.tokIdx, tokIdx);
          const maxIdx = Math.max(chunkStart.tokIdx, tokIdx);
          const slice = (para?.tokens || [])
            .filter((t) => t.idx >= minIdx && t.idx <= maxIdx)
            .map((t) => t.text)
            .join('')
            .trim();
          chunkDraft = { phrase: slice, sentence, meaning_zh: '' };
          chunkMode = false;
          chunkStart = null;
          rerender();
          return;
        }

        activeTokenKey = `${paraId}:${tokIdx}`;
        partnerTokenKey = partnerIdx !== '' && partnerIdx !== null ? `${paraId}:${partnerIdx}` : null;
        inspecting = true;
        pronunciationState = null;
        pronunciationRequestId += 1;
        stopAudio();
        rerender();

        let loadedData = null;
        try {
          const data = await api.inspectWord({
            article_id: article.id,
            surface,
            sentence,
            lemma_id: lemmaId,
          });
          loadedData = data;
          inspectedData = data;
          if (data.entry?.lemma_id) {
            sessionClickedLemmas.add(data.entry.lemma_id);
          }
          pronunciationState = data.pronunciation
            ? { lemma: data.entry?.lemma || '', loading: false, data: data.pronunciation, error: '' }
            : { lemma: data.entry?.lemma || '', loading: true, data: null, error: '' };
        } catch (err) {
          showToast(err.message, true);
        } finally {
          inspecting = false;
          rerender();
        }

        const loadedLemma = loadedData?.entry?.lemma;
        if (!loadedLemma) return;
        if (loadedData.pronunciation) {
          if (loadedData.pronunciation.available && autoPronounce) {
            playPronunciation(loadedData.pronunciation, { silent: true });
          }
        } else {
          resolvePronunciation(loadedLemma, { autoPlay: true });
        }
      });
    });

    root.querySelector('#btn-play-pronunciation')?.addEventListener('click', async () => {
      const lemma = inspectedData?.entry?.lemma;
      if (!lemma) return;
      if (pronunciationState?.lemma === lemma) {
        if (pronunciationState.loading) {
          showToast('正在查找真人读音…');
          return;
        }
        if (pronunciationState.data?.available) {
          playPronunciation(pronunciationState.data);
          return;
        }
        if (pronunciationState.data) {
          showToast(pronunciationState.data.message_zh || '暂未找到真人录音', true);
          return;
        }
      }
      if (inspectedData?.pronunciation?.available) {
        playPronunciation(inspectedData.pronunciation);
        return;
      }
      await resolvePronunciation(lemma, { autoPlay: true });
    });

    root.querySelector('#btn-withdraw-lookup')?.addEventListener('click', () => {
      const lid = inspectedData?.entry?.lemma_id;
      if (!lid) return;
      if (sessionClickedLemmas.has(lid)) {
        sessionClickedLemmas.delete(lid);
        showToast('已撤回本次点查，结算时按正常理解处理');
      } else {
        sessionClickedLemmas.add(lid);
      }
      rerender();
    });

    root.querySelector('#btn-toggle-stubborn')?.addEventListener('click', async () => {
      const lid = inspectedData?.entry?.lemma_id;
      if (!lid) return;
      try {
        const res = await api.toggleStubborn(lid);
        if (inspectedData.user_state) inspectedData.user_state.is_stubborn = res.is_stubborn ? 1 : 0;
        showToast(res.is_stubborn ? '已加入顽固词专题库' : '已取消顽固词标记');
        rerender();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Drills
    root.querySelectorAll('[data-comp]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-comp'));
        comprehensionAnswers[idx] = el.getAttribute('data-compval');
        rerender();
      });
    });

    root.querySelectorAll('[data-gdrill]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-gdrill'));
        genderAnswers[idx] = el.getAttribute('data-gval');
        rerender();
      });
    });

    root.querySelectorAll('[data-cdrill]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-cdrill'));
        collocationAnswers[idx] = el.getAttribute('data-cval');
        rerender();
      });
    });

    root.querySelectorAll('[data-trans-input]').forEach((el) => {
      el.addEventListener('input', () => {
        translationInputs[el.getAttribute('data-trans-input')] = el.value;
        translationFeedback = null;
      });
    });
    root.querySelector('#btn-toggle-translation-ref')?.addEventListener('click', () => {
      showTranslationReference = !showTranslationReference;
      rerender();
    });
    root.querySelector('#btn-grade-translation')?.addEventListener('click', async () => {
      const task = article.exercises?.translation_task;
      if (!task?.items?.length) return;
      const answers = task.items.map((item) => ({
        id: item.id,
        user_sentence: String(translationInputs[item.id] ?? '').trim(),
      }));
      if (answers.some((a) => !a.user_sentence)) {
        return showToast('请先填写两句德语翻译再提交', true);
      }
      gradingTranslation = true;
      rerender();
      try {
        const res = await api.gradeTranslation({ article_id: article.id, answers });
        translationFeedback = res.feedback;
        showToast('两句翻译已批改');
      } catch (err) {
        showToast(err.message, true);
      } finally {
        gradingTranslation = false;
        rerender();
      }
    });
    root.querySelector('#btn-generate-exercises')?.addEventListener('click', async () => {
      if (generatingExercises) return;
      generatingExercises = true;
      rerender();
      try {
        const res = await api.generateExercises(article.id);
        article.exercises = res.article.exercises;
        article.micro_grammar_notes = res.article.micro_grammar_notes;
        article.content_plan = res.article.content_plan;
        comprehensionAnswers = {};
        genderAnswers = {};
        collocationAnswers = {};
        translationInputs = {};
        translationFeedback = null;
        showTranslationReference = false;
        showToast('练习题已生成');
      } catch (err) {
        showToast(err.message, true);
      } finally {
        generatingExercises = false;
        rerender();
      }
    });

    root.querySelector('#sel-sentence-target')?.addEventListener('change', (e) => {
      sentenceTargetLemma = e.target.value;
    });
    root.querySelector('#inp-sentence-practice')?.addEventListener('input', (e) => {
      sentenceInput = e.target.value;
    });
    root.querySelector('#btn-grade-sentence')?.addEventListener('click', async () => {
      if (!sentenceInput.trim()) return showToast('请先输入德语句子', true);
      const info = article.vocab_in_context?.[sentenceTargetLemma];
      gradingSentence = true;
      rerender();
      try {
        const res = await api.gradeSentence({
          article_id: article.id,
          lemma_id: sentenceTargetLemma,
          target_lemma: info?.lemma || sentenceTargetLemma.split('::')[0],
          target_collocation: (info?.collocations || [])[0] || '',
          user_sentence: sentenceInput,
        });
        sentenceFeedback = res.feedback;
      } catch (err) {
        showToast(err.message, true);
      } finally {
        gradingSentence = false;
        rerender();
      }
    });

    root.querySelectorAll('[data-urating]').forEach((el) => {
      el.addEventListener('click', () => {
        userRating = el.getAttribute('data-urating');
        rerender();
      });
    });

    root.querySelector('#btn-complete-article')?.addEventListener('click', async () => {
      settling = true;
      rerender();
      try {
        const comprehensionQuestions = article.exercises?.reading_comprehension || [];
        const genderDrills = article.exercises?.gender_drills || [];
        const collocationClozes = article.exercises?.collocation_clozes || [];
        const res = await api.completeArticle(article.id, {
          clicked_lemma_ids: Array.from(sessionClickedLemmas),
          comprehension_results: comprehensionQuestions
            .map((q, i) => ({
              id: q.id,
              correct: comprehensionAnswers[i] !== undefined ? comprehensionAnswers[i] === q.options?.[q.answer_index] : null,
            }))
            .filter((x) => x.correct !== null),
          gender_results: genderDrills
            .map((d, i) => ({
              lemma: d.lemma,
              context_hint_de: d.context_hint_de,
              correct: genderAnswers[i] !== undefined ? genderAnswers[i] === d.answer : null,
            }))
            .filter((x) => x.correct !== null),
          collocation_results: collocationClozes
            .map((c, i) => ({
              target_lemma: c.target_lemma,
              question_de: c.question_de,
              correct: collocationAnswers[i] !== undefined ? collocationAnswers[i] === c.answer : null,
            }))
            .filter((x) => x.correct !== null),
          translation_result: translationFeedback ? {
            overall_score_1_to_5: translationFeedback.overall_score_1_to_5,
            overall_feedback_zh: translationFeedback.overall_feedback_zh,
            items: (translationFeedback.items || []).map((item) => ({
              id: item.id,
              passed: Boolean(item.passed),
              score_1_to_5: item.score_1_to_5,
              target_word_errors: item.target_word_errors || [],
            })),
          } : null,
          user_rating: userRating,
        });
        settlementResult = res.summary;
        article.read_status = 'completed';
        showToast('阅读与记忆曲线结算完成！');
        await onRefreshDashboard();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        settling = false;
        rerender();
      }
    });
  }

  return { render, bind };
}
