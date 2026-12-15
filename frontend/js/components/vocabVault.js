import { api } from '../api.js';
import { escapeHtml, genderBadgeHtml, showToast } from '../state.js';

export function createVocabVaultController({ onRefreshDashboard }) {
  let filter = 'all';
  let query = '';
  let items = [];
  let loading = false;
  let detailModal = null; // { item, logs }
  let detailPronunciationState = null; // { loading, data, error }

  // Quick Flashcard Mode
  let drillActive = false;
  let drillQueue = [];
  let drillIdx = 0;
  let drillRevealed = false;
  let drillGenderPicked = null;

  async function load() {
    loading = true;
    try {
      const res = await api.listVocab(filter, query);
      items = res.items || [];
    } catch (err) {
      showToast(err.message, true);
    } finally {
      loading = false;
    }
  }

  function render() {
    if (drillActive) {
      return renderQuickDrill();
    }

    return `
      <div class="container">
        <div class="card" style="margin-bottom:18px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
            <div>
              <h2 class="card-title" style="margin-bottom:4px;">个人词库与艾宾浩斯曲线追踪</h2>
              <div class="muted">共 ${items.length} 条记录 · 支持按到期状态、顽固度、词性薄弱点筛选</div>
            </div>
            <div style="display:flex;gap:10px;align-items:center;">
              <button type="button" class="btn btn-primary" id="btn-start-drill">⚡ 极速卡片 & 词性刷题</button>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;margin-top:16px;">
            <div class="chip-list">
              ${[
                { id: 'all', label: '全部词汇' },
                { id: 'due', label: '今日到期' },
                { id: 'stubborn', label: '顽固难词' },
                { id: 'weak_gender', label: '词性待加强' },
                { id: 'chunks', label: '搭配词块' },
              ].map((f) => `
                <button type="button" class="chip ${filter === f.id ? 'selected' : ''}" data-vfilter="${f.id}">${f.label}</button>
              `).join('')}
            </div>
            <input type="text" id="inp-vocab-search" value="${escapeHtml(query)}" placeholder="搜索德语词或中文释义..." style="max-width:260px;" />
          </div>
        </div>

        <div class="card">
          ${loading ? `<p class="muted">加载词库中...</p>` : items.length === 0 ? `
            <p class="muted">当前筛选下没有词条。阅读文章并点击不认识的单词，它们会自动进入这里。</p>
          ` : `
            <div class="article-list">
              ${items.map((w) => `
                <div class="article-item" data-vocab-detail="${escapeHtml(w.lemma_id)}">
                  <div style="min-width:0;">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      ${genderBadgeHtml(w.pos, w.gender)}
                      <strong style="font-size:1.05rem;">${escapeHtml(w.lemma)}</strong>
                      ${w.plural_or_forms ? `<span class="muted">${escapeHtml(w.plural_or_forms)}</span>` : ''}
                      <span style="margin-left:4px;">${escapeHtml(w.meaning_zh)}</span>
                      ${w.is_stubborn || w.lapses >= 2 ? `<span class="gender-badge gender-die">顽固</span>` : ''}
                    </div>
                    <div class="muted" style="font-size:0.82rem;margin-top:3px;">
                      遇到 ${w.exposure_count} 次 · 点查 ${w.lookup_count} 次 · 遗忘 ${w.lapses} 次 ·
                      稳定性 S=${Number(w.fsrs_stability || 0).toFixed(1)}天 ·
                      ${w.is_due ? '<strong style="color:#c77700;">已到期</strong>' : `下次复习 ${w.next_review_at.slice(0, 10)}`}
                    </div>
                  </div>
                  <button type="button" class="btn btn-sm">痕迹详情</button>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        ${detailModal ? renderDetailModal(detailModal) : ''}
      </div>
    `;
  }

  function renderQuickDrill() {
    const card = drillQueue[drillIdx];
    if (!card) {
      return `
        <div class="container" style="max-width:640px;">
          <div class="card" style="text-align:center;padding:36px;">
            <h2>🎉 本轮极速复习完成！</h2>
            <p class="muted">所有到期词条的 FSRS 曲线已更新，它们会在后续阅读文章中按新间隔自然复现。</p>
            <button type="button" class="btn btn-primary" id="btn-exit-drill">返回词库列表</button>
          </div>
        </div>
      `;
    }

    const isNoun = card.pos === 'N' && card.gender;
    return `
      <div class="container" style="max-width:680px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <button type="button" class="btn btn-sm" id="btn-exit-drill">← 退出复习</button>
          <span class="muted">进度 ${drillIdx + 1} / ${drillQueue.length}</span>
        </div>

        <div class="card" style="padding:28px;">
          <div style="text-align:center;margin-bottom:20px;">
            <div class="muted" style="margin-bottom:6px;">${escapeHtml(card.cefr_level || 'A2')} · ${escapeHtml(card.pos)}</div>
            <div style="font-size:2rem;font-weight:700;font-family:Georgia,serif;">${escapeHtml(card.lemma)}</div>
            ${card.plural_or_forms && drillRevealed ? `<div class="muted">${escapeHtml(card.plural_or_forms)}</div>` : ''}
          </div>

          ${isNoun && !drillRevealed ? `
            <div style="text-align:center;margin-bottom:16px;">
              <div class="muted" style="margin-bottom:8px;">先选词性再翻牌（快捷键 1 / 2 / 3）：</div>
              <div style="display:flex;justify-content:center;gap:10px;">
                <button type="button" class="btn" data-drill-gender="der"><span class="gender-badge gender-der">1 · der</span></button>
                <button type="button" class="btn" data-drill-gender="die"><span class="gender-badge gender-die">2 · die</span></button>
                <button type="button" class="btn" data-drill-gender="das"><span class="gender-badge gender-das">3 · das</span></button>
              </div>
            </div>
          ` : ''}

          ${!drillRevealed ? `
            <div style="text-align:center;">
              <button type="button" class="btn btn-primary" id="btn-reveal-drill">显示释义与搭配</button>
            </div>
          ` : `
            <div>
              ${isNoun && drillGenderPicked ? `
                <div class="${drillGenderPicked === card.gender ? 'banner-info' : 'banner-note'}" style="margin-bottom:12px;">
                  ${drillGenderPicked === card.gender
                    ? `✅ 词性正确：<strong>${card.gender} ${escapeHtml(card.lemma)}</strong>`
                    : `❌ 你选了 ${drillGenderPicked}，正确应为 <strong>${card.gender} ${escapeHtml(card.lemma)}</strong>`}
                </div>
              ` : ''}

              <div style="font-size:1.15rem;font-weight:600;text-align:center;margin-bottom:14px;">
                ${isNoun ? `${genderBadgeHtml(card.pos, card.gender)} ` : ''}${escapeHtml(card.meaning_zh)}
              </div>

              ${card.collocations?.length ? `
                <div class="drill-card">
                  <strong>核心搭配：</strong>
                  <ul style="margin:6px 0 0;padding-left:18px;">
                    ${card.collocations.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}

              ${card.sample_sentences?.length ? `
                <div class="drill-card">
                  <strong>例句语境：</strong>
                  <div style="font-family:Georgia,serif;margin-top:4px;">${escapeHtml(card.sample_sentences[0].de)}</div>
                  ${card.sample_sentences[0].zh ? `<div class="muted">${escapeHtml(card.sample_sentences[0].zh)}</div>` : ''}
                </div>
              ` : ''}

              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:16px;">
                <button type="button" class="btn" data-fsrs-rate="1" style="border-color:#d1384f;color:#d1384f;">1 · 忘了</button>
                <button type="button" class="btn" data-fsrs-rate="2" style="border-color:#c77700;color:#c77700;">2 · 模糊</button>
                <button type="button" class="btn btn-primary" data-fsrs-rate="3">3 · 想起</button>
                <button type="button" class="btn" data-fsrs-rate="4" style="border-color:#198754;color:#198754;">4 · 很熟</button>
              </div>
            </div>
          `}
        </div>
      </div>
    `;
  }

  function renderDetailPronunciation() {
    const state = detailPronunciationState;
    if (state?.loading) {
      return `<div class="pronunciation-row muted">正在查找真人读音…</div>`;
    }
    if (state?.error) {
      return `
        <div class="pronunciation-row">
          <span class="muted">读音查找失败：${escapeHtml(state.error)}</span>
          <button type="button" class="btn btn-sm pronunciation-btn" id="btn-vocab-play-pronunciation">重试</button>
        </div>
      `;
    }
    const pronunciation = state?.data;
    if (pronunciation?.available) {
      const credit = [pronunciation.artist, pronunciation.license].filter(Boolean).join(' · ');
      const sourceUrl = pronunciation.file_page_url || pronunciation.source_url || '';
      return `
        <div class="pronunciation-box">
          <button type="button" class="btn btn-sm btn-primary pronunciation-btn" id="btn-vocab-play-pronunciation">▶ 播放真人读音</button>
          ${credit || sourceUrl ? `
            <div class="pronunciation-credit muted">
              ${credit ? escapeHtml(credit) : ''}${credit && sourceUrl ? ' · ' : ''}${sourceUrl ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener">来源与许可</a>` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }
    if (pronunciation) {
      return `<div class="pronunciation-row muted">${escapeHtml(pronunciation.message_zh || '暂未找到真人录音')}</div>`;
    }
    return `
      <div class="pronunciation-row">
        <button type="button" class="btn btn-sm pronunciation-btn" id="btn-vocab-play-pronunciation">▶ 查找真人读音</button>
      </div>
    `;
  }

  function renderDetailModal({ item, logs }) {
    return `
      <div class="modal-backdrop" id="modal-close-bg">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div style="display:flex;align-items:center;gap:8px;">
              ${genderBadgeHtml(item.pos, item.gender)}
              <h2 style="margin:0;">${escapeHtml(item.lemma)}</h2>
            </div>
            <button type="button" class="btn btn-sm" id="btn-close-modal">关闭</button>
          </div>

          ${renderDetailPronunciation()}

          ${item.plural_or_forms ? `<div class="muted" style="margin-top:4px;">形态：${escapeHtml(item.plural_or_forms)}</div>` : ''}
          <div style="font-size:1.1rem;font-weight:600;margin:12px 0;">${escapeHtml(item.meaning_zh)}</div>

          ${item.compound_info ? `<div class="banner-note">${escapeHtml(item.compound_info.explanation)}</div>` : ''}
          ${item.gender_hint ? `<div class="muted" style="margin-bottom:10px;">💡 ${escapeHtml(item.gender_hint)}</div>` : ''}

          ${item.collocations?.length ? `
            <div style="margin-bottom:12px;">
              <strong>核心搭配：</strong>
              <ul style="margin:4px 0;padding-left:18px;">
                ${item.collocations.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}

          <hr class="section-divider" />
          <div style="font-weight:600;margin-bottom:8px;">历史暴露与复习记录 (${logs.length})</div>
          ${logs.length === 0 ? `<p class="muted">暂无历史记录</p>` : logs.map((l) => `
            <div class="timeline-item">
              <div class="muted" style="font-size:0.8rem;">
                ${l.created_at.slice(0, 16).replace('T', ' ')} · ${escapeHtml(l.action_type)} ${l.title_de ? `· 《${escapeHtml(l.title_de)}》` : ''}
              </div>
              ${l.context_sentence ? `<div>${escapeHtml(l.context_sentence)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function bind(root, rerender) {
    root.querySelectorAll('[data-vfilter]').forEach((el) => {
      el.addEventListener('click', async () => {
        filter = el.getAttribute('data-vfilter');
        await load();
        rerender();
      });
    });

    root.querySelector('#inp-vocab-search')?.addEventListener('input', async (e) => {
      const val = e.target.value;
      const pos = e.target.selectionStart ?? val.length;
      query = val;
      await load();
      rerender();
      const restored = document.getElementById('inp-vocab-search');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(pos, pos);
      }
    });

    root.querySelectorAll('[data-vocab-detail]').forEach((el) => {
      el.addEventListener('click', async () => {
        const lid = el.getAttribute('data-vocab-detail');
        try {
          const detail = await api.getVocabDetail(lid);
          detailModal = detail;
          detailPronunciationState = detail.pronunciation
            ? { loading: false, data: detail.pronunciation, error: '' }
            : null;
          rerender();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    root.querySelector('#btn-vocab-play-pronunciation')?.addEventListener('click', async () => {
      const item = detailModal?.item;
      if (!item) return;
      if (detailPronunciationState?.loading) {
        showToast('正在查找真人读音…');
        return;
      }
      if (detailPronunciationState?.data && !detailPronunciationState.data.available) {
        showToast(detailPronunciationState.data.message_zh || '暂未找到真人录音', true);
        return;
      }
      let pronunciation = detailPronunciationState?.data;
      try {
        if (!pronunciation) {
          detailPronunciationState = { loading: true, data: null, error: '' };
          rerender();
          const res = await api.getPronunciation(item.lemma);
          pronunciation = res.pronunciation;
          detailPronunciationState = { loading: false, data: pronunciation, error: '' };
          rerender();
        }
        if (!pronunciation?.available) {
          showToast(pronunciation?.message_zh || '暂未找到真人录音', true);
          return;
        }
        const audio = new Audio(pronunciation.audio_url);
        audio.play().catch(() => showToast('播放失败：请检查网络，或再点一次播放按钮', true));
      } catch (err) {
        detailPronunciationState = { loading: false, data: null, error: err.message || '请稍后再试' };
        showToast(err.message || '查找读音失败', true);
        rerender();
      }
    });

    root.querySelector('#btn-close-modal')?.addEventListener('click', () => {
      detailModal = null;
      detailPronunciationState = null;
      rerender();
    });
    root.querySelector('#modal-close-bg')?.addEventListener('click', () => {
      detailModal = null;
      detailPronunciationState = null;
      rerender();
    });

    root.querySelector('#btn-start-drill')?.addEventListener('click', async () => {
      const dueRes = await api.listVocab('due', '');
      drillQueue = (dueRes.items?.length ? dueRes.items : items).slice(0, 15);
      if (!drillQueue.length) return showToast('词库暂无可复习的词条', true);
      drillIdx = 0;
      drillRevealed = false;
      drillGenderPicked = null;
      drillActive = true;
      rerender();
    });

    root.querySelector('#btn-exit-drill')?.addEventListener('click', async () => {
      drillActive = false;
      await load();
      await onRefreshDashboard();
      rerender();
    });

    root.querySelectorAll('[data-drill-gender]').forEach((el) => {
      el.addEventListener('click', () => {
        drillGenderPicked = el.getAttribute('data-drill-gender');
        drillRevealed = true;
        rerender();
      });
    });

    root.querySelector('#btn-reveal-drill')?.addEventListener('click', () => {
      drillRevealed = true;
      rerender();
    });

    root.querySelectorAll('[data-fsrs-rate]').forEach((el) => {
      el.addEventListener('click', async () => {
        const card = drillQueue[drillIdx];
        const rating = Number(el.getAttribute('data-fsrs-rate'));
        const genderCorrect = card.pos === 'N' && card.gender && drillGenderPicked
          ? drillGenderPicked === card.gender
          : null;
        try {
          await api.reviewVocab({ lemma_id: card.lemma_id, rating, gender_correct: genderCorrect });
          drillIdx++;
          drillRevealed = false;
          drillGenderPicked = null;
          rerender();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  function handleKeydown(e) {
    if (!drillActive || detailModal) return;
    const card = drillQueue[drillIdx];
    if (!card) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (!drillRevealed && card.pos === 'N' && card.gender) {
      const gMap = { '1': 'der', '2': 'die', '3': 'das' };
      if (gMap[e.key]) {
        drillGenderPicked = gMap[e.key];
        drillRevealed = true;
        document.querySelector(`[data-drill-gender="${gMap[e.key]}"]`)?.click();
      } else if (e.key === ' ') {
        e.preventDefault();
        document.getElementById('btn-reveal-drill')?.click();
      }
    } else if (!drillRevealed && e.key === ' ') {
      e.preventDefault();
      document.getElementById('btn-reveal-drill')?.click();
    } else if (drillRevealed && ['1', '2', '3', '4'].includes(e.key)) {
      document.querySelector(`[data-fsrs-rate="${e.key}"]`)?.click();
    }
  }

  return { load, render, bind, handleKeydown };
}
