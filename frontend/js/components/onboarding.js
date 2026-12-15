import { api } from '../api.js';
import { escapeHtml, setState, showToast } from '../state.js';

const TOPIC_OPTIONS = ['日常生活', '职场与学习', '科技与未来', '旅行与文化', '租房与城市生活', '幽默微故事'];

export function createOnboardingController(onDone) {
  let step = 1; // 1: baseline+quiz, 2: calibration passage, 3: diagnosis summary
  let selfLevel = 'A2';
  let selectedTopics = ['日常生活', '职场与学习'];
  let quizQuestions = [];
  let quizAnswers = {};
  let quizMeta = { quiz_score: 0, quiz_notes: '' };
  let passage = null;
  let clickedWords = new Set();
  let compAnswers = {};
  let diagnosisResult = null;
  let busy = false;

  async function ensureQuizLoaded() {
    if (quizQuestions.length) return;
    const data = await api.onboardingQuiz();
    quizQuestions = data.questions || [];
  }

  function render() {
    if (step === 1) {
      return `
        <div class="container" style="max-width:860px;">
          <div class="card">
            <h2 class="card-title">Step 1 / 2 · 初始水平摸底与兴趣设置</h2>
            <p class="muted">只需 1~2 分钟，完成后 AI 会为你生成贴合当前水平的德语短文，并在阅读中持续校准。</p>

            <div style="margin:18px 0;">
              <label style="font-weight:600;display:block;margin-bottom:8px;">1. 你目前大致的德语水平</label>
              <div class="chip-list">
                ${[
                  { id: 'A1', label: 'A1 刚起步 / 零基础' },
                  { id: 'A2', label: 'A2 基础日常交流' },
                  { id: 'B1', label: 'B1 进阶独立阅读' },
                  { id: 'B2', label: 'B2 流利阅读长文' },
                ].map((lv) => `
                  <button type="button" class="chip ${selfLevel === lv.id ? 'selected' : ''}" data-level="${lv.id}">${lv.label}</button>
                `).join('')}
              </div>
            </div>

            <div style="margin:18px 0;">
              <label style="font-weight:600;display:block;margin-bottom:8px;">2. 偏好的阅读主题（可多选）</label>
              <div class="chip-list">
                ${TOPIC_OPTIONS.map((t) => `
                  <button type="button" class="chip ${selectedTopics.includes(t) ? 'selected' : ''}" data-topic="${escapeHtml(t)}">${escapeHtml(t)}</button>
                `).join('')}
              </div>
            </div>

            <hr class="section-divider" />
            <h3 style="margin:0 0 10px;font-size:1rem;">3. 5 道快速摸底微测（词性 · 可分动词 · 搭配 · 语序）</h3>
            ${quizQuestions.map((q, idx) => `
              <div class="drill-card">
                <div style="font-weight:600;margin-bottom:6px;">${idx + 1}. [${q.level}] ${escapeHtml(q.prompt)}</div>
                <div class="option-row">
                  ${q.options.map((opt, oi) => `
                    <button type="button" class="option-btn ${quizAnswers[q.id] === oi ? 'picked' : ''}" data-qid="${q.id}" data-oi="${oi}">
                      ${escapeHtml(opt)}
                    </button>
                  `).join('')}
                </div>
              </div>
            `).join('')}

            <div style="display:flex;gap:12px;justify-content:flex-end;margin-top:16px;">
              <button type="button" class="btn" id="btn-skip-ai" ${busy ? 'disabled' : ''}>跳过 AI 试读，直接快速进入</button>
              <button type="button" class="btn btn-primary" id="btn-next-calib" ${busy ? 'disabled' : ''}>
                ${busy ? 'DeepSeek 生成试读短文中...' : '生成校准短文 →'}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    if (step === 2 && passage) {
      return `
        <div class="container" style="max-width:860px;">
          <div class="card">
            <h2 class="card-title">Step 2 / 2 · 试读校准短文</h2>
            <div class="banner-info" style="margin-bottom:16px;">
              请通读下方短文，并<strong>点击所有你不认识或拿不准意思的德语单词</strong>（已标记 ${clickedWords.size} 个）。这些词会自动进入你的初始记忆队列。
            </div>

            <h3 style="margin:0 0 10px;font-family:Georgia,serif;">${escapeHtml(passage.title_de || 'Kalibrierungstext')}</h3>
            <div class="reader-article" style="padding:14px 18px;background:#fcfbf8;border:1px solid var(--border);border-radius:10px;margin-bottom:18px;">
              <p>
                ${(passage.tokens || []).map((tok) => {
                  if (!tok.is_word) return escapeHtml(tok.text);
                  const marked = clickedWords.has(tok.text);
                  return `<span class="tok-word ${marked ? 'clicked-session' : ''}" data-calib-word="${escapeHtml(tok.text)}">${escapeHtml(tok.text)}</span>`;
                }).join('')}
              </p>
            </div>

            <h3 style="margin:0 0 10px;font-size:1rem;">理解确认（共 ${(passage.comprehension_questions || []).length} 题）</h3>
            ${(passage.comprehension_questions || []).map((q, idx) => `
              <div class="drill-card">
                <div style="font-weight:600;margin-bottom:6px;">${idx + 1}. ${escapeHtml(q.question_zh)}</div>
                <div class="option-row">
                  ${(q.options || []).map((opt, oi) => `
                    <button type="button" class="option-btn ${compAnswers[idx] === oi ? 'picked' : ''}" data-cidx="${idx}" data-coi="${oi}">
                      ${escapeHtml(opt)}
                    </button>
                  `).join('')}
                </div>
              </div>
            `).join('')}

            <div style="display:flex;justify-content:space-between;margin-top:16px;">
              <button type="button" class="btn" id="btn-back-step1" ${busy ? 'disabled' : ''}>← 返回上一步</button>
              <button type="button" class="btn btn-primary" id="btn-finish-calib" ${busy ? 'disabled' : ''}>
                ${busy ? 'AI 正在生成水平诊断...' : '提交并完成定级'}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    if (step === 3 && diagnosisResult) {
      const d = diagnosisResult.diagnosis;
      return `
        <div class="container" style="max-width:720px;">
          <div class="card">
            <h2 class="card-title">定级诊断完成</h2>
            <div class="stats-grid" style="margin-top:12px;">
              <div class="stat-box">
                <div class="stat-label">初始 CEFR 等级</div>
                <div class="stat-value" style="color:var(--accent);">${escapeHtml(d.cefr_label)} (${d.cefr_score})</div>
              </div>
              <div class="stat-box">
                <div class="stat-label">估测词汇量</div>
                <div class="stat-value">${d.estimated_vocab_count}</div>
              </div>
            </div>
            <div style="margin:14px 0;">
              <strong>重点关注方向：</strong>
              <div class="chip-list" style="margin-top:6px;">
                ${(d.weak_grammar_tags || []).map((t) => `<span class="chip">${escapeHtml(t)}</span>`).join('')}
              </div>
            </div>
            <p style="background:#fcfbf8;padding:12px 16px;border-radius:10px;border:1px solid var(--border);">
              ${escapeHtml(d.diagnostic_summary_zh)}
            </p>
            <div style="text-align:right;margin-top:16px;">
              <button type="button" class="btn btn-primary" id="btn-enter-app">进入今日学习台 →</button>
            </div>
          </div>
        </div>
      `;
    }

    return `<div class="container"><div class="card">加载定级模块中...</div></div>`;
  }

  function bind(root, rerender) {
    root.querySelectorAll('[data-level]').forEach((el) => {
      el.addEventListener('click', () => {
        selfLevel = el.getAttribute('data-level');
        rerender();
      });
    });

    root.querySelectorAll('[data-topic]').forEach((el) => {
      el.addEventListener('click', () => {
        const t = el.getAttribute('data-topic');
        if (selectedTopics.includes(t)) {
          if (selectedTopics.length > 1) selectedTopics = selectedTopics.filter((x) => x !== t);
        } else {
          selectedTopics = [...selectedTopics, t];
        }
        rerender();
      });
    });

    root.querySelectorAll('[data-qid]').forEach((el) => {
      el.addEventListener('click', () => {
        quizAnswers[el.getAttribute('data-qid')] = Number(el.getAttribute('data-oi'));
        rerender();
      });
    });

    root.querySelector('#btn-skip-ai')?.addEventListener('click', async () => {
      busy = true;
      rerender();
      try {
        let correct = 0;
        for (const q of quizQuestions) if (quizAnswers[q.id] === q.answer_index) correct++;
        const score = quizQuestions.length ? correct / quizQuestions.length : 0.5;
        await api.onboardingComplete({
          self_estimated_level: selfLevel,
          topics: selectedTopics,
          quiz_score: score,
          skip_ai: true,
        });
        showToast('已完成快速定级！');
        await onDone();
      } catch (err) {
        showToast(err.message, true);
      } finally {
        busy = false;
      }
    });

    root.querySelector('#btn-next-calib')?.addEventListener('click', async () => {
      busy = true;
      rerender();
      try {
        const res = await api.onboardingCalibration({
          self_estimated_level: selfLevel,
          topics: selectedTopics,
          quiz_answers: quizAnswers,
        });
        quizMeta = { quiz_score: res.quiz_score, quiz_notes: res.quiz_notes };
        passage = res.passage;
        clickedWords = new Set();
        compAnswers = {};
        step = 2;
      } catch (err) {
        showToast(err.message, true);
      } finally {
        busy = false;
        rerender();
      }
    });

    root.querySelectorAll('[data-calib-word]').forEach((el) => {
      el.addEventListener('click', () => {
        const w = el.getAttribute('data-calib-word');
        if (clickedWords.has(w)) clickedWords.delete(w);
        else clickedWords.add(w);
        rerender();
      });
    });

    root.querySelectorAll('[data-cidx]').forEach((el) => {
      el.addEventListener('click', () => {
        compAnswers[Number(el.getAttribute('data-cidx'))] = Number(el.getAttribute('data-coi'));
        rerender();
      });
    });

    root.querySelector('#btn-back-step1')?.addEventListener('click', () => {
      step = 1;
      rerender();
    });

    root.querySelector('#btn-finish-calib')?.addEventListener('click', async () => {
      busy = true;
      rerender();
      try {
        diagnosisResult = await api.onboardingComplete({
          self_estimated_level: selfLevel,
          topics: selectedTopics,
          quiz_score: quizMeta.quiz_score,
          quiz_notes: quizMeta.quiz_notes,
          passage_text: passage.text_de,
          clicked_words: Array.from(clickedWords),
          comprehension_questions: passage.comprehension_questions || [],
          comprehension_answers: Object.values(compAnswers),
        });
        step = 3;
      } catch (err) {
        showToast(err.message, true);
      } finally {
        busy = false;
        rerender();
      }
    });

    root.querySelector('#btn-enter-app')?.addEventListener('click', async () => {
      await onDone();
    });
  }

  return { ensureQuizLoaded, render, bind };
}
