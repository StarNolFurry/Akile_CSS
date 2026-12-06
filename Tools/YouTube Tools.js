// ==UserScript==
// @name         YouTube Tools
// @namespace    https://greasyfork.org/zh-CN/scripts/600731-youtube-tools
// @version      5.4.1
// @description  自动将 YouTube 视频设置为最高可用画质，自动跳过/加速播放广告，将详细统计信息中的 Connection Speed (Kbps) 换算为 MB/s，并自动检测 YouTube 所在地区、IP 及视频 CDN 节点，另支持一键开启 YouTube 毛玻璃界面效果。稳定、高效、省心。
// @author       StarNol
// @match        *://*.youtube.com/*
// @exclude      *://*.youtube.com/shorts/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=youtube.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @connect      redirector.googlevideo.com
// @connect      ipwho.is
// @run-at       document-end
// @license      MIT
// @updateURL    https://update.greasyfork.org/scripts/600731/YouTube%20Tools.meta.js
// @downloadURL  https://update.greasyfork.org/scripts/600731/YouTube%20Tools.user.js
// ==/UserScript==

(function () {
    'use strict';

    // ========== 固定画质尝试顺序（从高到低，自动依次尝试选最高） ==========
    const QUALITY_ORDER = [
        { id: 'highres',     label: '原画' },
        { id: 'hd2160',      label: '4K (2160p)' },
        { id: 'hd1440',      label: '2K (1440p)' },
        { id: 'premium1080', label: '1080P Premium' },  // 虚拟等级：需通过 getAvailableQualityData 检测增强码率
        { id: 'hd1080',      label: '1080P' },
        { id: 'hd720',       label: '720P' },
        { id: 'large',       label: '480P' },
        { id: 'medium',      label: '360P' },
        { id: 'small',       label: '240P' },
        { id: 'tiny',        label: '144P' }
    ];

    // ========== 毛玻璃背景来源 ==========
    const DEFAULT_GLASS_BACKGROUND = 'https://www.cloudewl.cn/view.php/a79578277c6ab8cf7dbfb46a749a976f.jpg';
    const GLASS_BG_PRESETS = [
        { label: '默认渐变背景', value: '' },
        { label: '作者图片', value: DEFAULT_GLASS_BACKGROUND },
        { label: '随机福瑞', value: 'https://api.furry.ist/furry-img/' },
        { label: '每日 Bing 壁纸', value: 'https://uapis.cn/api/v1/image/bing-daily' },
        { label: '自定义图片', value: '__custom__' }
    ];

    // ========== 配置系统（GM 持久化） ==========
    const DEFAULT_CONFIG = {
        setQuality: true,             // 自动最高画质开关
        qualityOrder: QUALITY_ORDER.map(q => q.id), // 画质优先顺序（越靠前优先级越高，可在设置中调整）
        convertSpeed: true,
        detectRegion: true,
        showPopup: true,
        popupPosition: 'bottom-right', // 弹窗位置：top-left | top-right | bottom-left | bottom-right
        skipAds: true,                // 自动跳过广告开关
        adCheckInterval: 500,         // 广告检查频率 (毫秒)
        frostedGlass: false,          // 毛玻璃界面效果开关（默认关闭，纯视觉增强）
        glassBackground: DEFAULT_GLASS_BACKGROUND, // 毛玻璃背景来源（空字符串 = 默认渐变）
        debug: false
    };

    // ========== 配置存储（GM_* 优先，缺失时自动回退 localStorage） ==========
    // 部分油猴管理器（Greasemonkey 4、部分手机/Safari 脚本管理器）没有同步版
    // GM_getValue / GM_setValue。首次安装在这些管理器上直接调用会抛异常，
    // 整个 IIFE 在初始化阶段就崩溃，菜单注册不上 → 表现为“无法打开设置弹窗”。
    const storage = (() => {
        const gmGet = (typeof GM_getValue === 'function') ? GM_getValue : null;
        const gmSet = (typeof GM_setValue === 'function') ? GM_setValue : null;
        return {
            get(key, defVal) {
                try {
                    if (gmGet) {
                        const v = gmGet(key, defVal);
                        return (v === undefined || v === null) ? defVal : v;
                    }
                    const raw = localStorage.getItem(key);
                    return raw === null ? defVal : raw;
                } catch (e) { return defVal; }
            },
            set(key, val) {
                try {
                    if (gmSet) { gmSet(key, val); return; }
                    localStorage.setItem(key, val);
                } catch (e) {}
            }
        };
    })();

    let CONFIG = loadConfig();

    function loadConfig() {
        const stored = storage.get('yt_tools_config', null);
        let cfg = Object.assign({}, DEFAULT_CONFIG);
        if (stored) {
            try {
                cfg = Object.assign(cfg, typeof stored === 'string' ? JSON.parse(stored) : stored);
            } catch (e) {}
        }
        // 弹窗位置容错：存储值非法时回退默认右下角
        const validPositions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
        if (!validPositions.includes(cfg.popupPosition)) cfg.popupPosition = 'bottom-right';
        // 画质优先顺序容错：首次安装/旧版本无此字段或数据异常时静默补齐
        cfg.qualityOrder = normalizeQualityOrder(cfg.qualityOrder);
        return cfg;
    }

    function saveConfig() {
        storage.set('yt_tools_config', JSON.stringify(CONFIG));
    }

    // ========== 画质优先顺序 ==========
    // 校验并补全顺序：剔除未知 id、去重，并补齐新增的画质档位（保持默认相对顺序）
    function normalizeQualityOrder(list) {
        const validIds = QUALITY_ORDER.map(q => q.id);
        const result = [];
        if (Array.isArray(list)) {
            for (const id of list) {
                if (validIds.includes(id) && !result.includes(id)) result.push(id);
            }
        }
        for (const id of validIds) {
            if (!result.includes(id)) result.push(id);
        }
        return result;
    }

    function getQualityOrder() {
        return normalizeQualityOrder(CONFIG.qualityOrder);
    }

    function describeQualityOrder() {
        return getQualityOrder().map(id => {
            const item = QUALITY_ORDER.find(q => q.id === id);
            return item ? item.label : id;
        }).join(' → ');
    }

    // ========== 设置弹窗 ==========
    function openSettingsPopup() {
        const old = document.getElementById('yt-tools-settings-overlay');
        if (old) old.remove();

        const overlay = document.createElement('div');
        overlay.id = 'yt-tools-settings-overlay';
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.6); z-index: 2147483647;
            display: flex; align-items: center; justify-content: center;
            font-family: 'Segoe UI', Roboto, sans-serif;
        `;

        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: #1c1c1e; color: #fff; border-radius: 12px;
            padding: 28px 32px; width: 460px; max-height: 85vh; overflow-y: auto;
            box-shadow: 0 20px 60px rgba(0,0,0,0.5); border: 1px solid rgba(255,255,255,0.1);
        `;

        dialog.innerHTML = `
            <div style="font-size: 20px; font-weight: 700; margin-bottom: 20px; display: flex; align-items: center; gap: 8px;">
                <span style="width: 8px; height: 8px; background: #ff0000; border-radius: 50%;"></span>
                YouTube Tools 设置
            </div>

            <div style="margin-bottom: 18px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-setQuality" ${CONFIG.setQuality ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>自动选择最高画质</span>
                </label>
                <div style="margin-left: 26px; font-size: 12px; color: #999; line-height: 1.7;">
                    开启后按下方设定的优先顺序依次尝试，<br>自动调整到当前视频可用的最高可用画质
                </div>
                <div style="margin-left: 26px; margin-top: 12px; display: flex; align-items: center; gap: 10px;">
                    <button id="cfg-quality-order-btn" style="padding: 6px 14px; font-size: 12px; border-radius: 6px;
                        border: 1px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.06);
                        color: #ddd; cursor: pointer; white-space: nowrap;">画质优先顺序设置</button>
                    <span id="cfg-quality-order-summary" style="font-size: 11px; color: #888; flex: 1; min-width: 0;
                        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"></span>
                </div>
            </div>

            <div style="margin-bottom: 18px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-skipAds" ${CONFIG.skipAds ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>自动跳过广告</span>
                </label>
                <div style="margin-left: 26px; font-size: 12px; color: #999; line-height: 1.7;">
                    自动点击「跳过广告」按钮、关闭横幅广告、<br>并对不可跳过的广告静音加速播放 (16x)
                </div>
            </div>

            <div style="margin-bottom: 18px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-convertSpeed" ${CONFIG.convertSpeed ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>网速换算 (Kbps → MB/s)</span>
                </label>
            </div>

            <div style="margin-bottom: 18px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-detectRegion" ${CONFIG.detectRegion ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>地区 / IP / CDN 检测</span>
                </label>
            </div>

            <div style="margin-bottom: 18px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-showPopup" ${CONFIG.showPopup ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>弹窗提示</span>
                </label>
                <div style="margin-left: 26px; font-size: 12px; color: #999; margin-bottom: 6px;">弹窗显示位置</div>
                <div style="margin-left: 26px; display: flex; gap: 16px; font-size: 13px; flex-wrap: wrap;">
                    <label style="display: flex; align-items: center; cursor: pointer;">
                        <input type="radio" name="cfg-popup-pos" value="top-left" ${CONFIG.popupPosition === 'top-left' ? 'checked' : ''} style="margin-right: 4px; cursor: pointer;">左上角
                    </label>
                    <label style="display: flex; align-items: center; cursor: pointer;">
                        <input type="radio" name="cfg-popup-pos" value="bottom-left" ${CONFIG.popupPosition === 'bottom-left' ? 'checked' : ''} style="margin-right: 4px; cursor: pointer;">左下角
                    </label>
                    <label style="display: flex; align-items: center; cursor: pointer;">
                        <input type="radio" name="cfg-popup-pos" value="top-right" ${CONFIG.popupPosition === 'top-right' ? 'checked' : ''} style="margin-right: 4px; cursor: pointer;">右上角
                    </label>
                    <label style="display: flex; align-items: center; cursor: pointer;">
                        <input type="radio" name="cfg-popup-pos" value="bottom-right" ${CONFIG.popupPosition === 'bottom-right' ? 'checked' : ''} style="margin-right: 4px; cursor: pointer;">右下角
                    </label>
                </div>
            </div>

            <div style="margin-bottom: 18px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-frostedGlass" ${CONFIG.frostedGlass ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>开启 YouTube 毛玻璃效果</span>
                </label>
                <div style="margin-left: 26px; font-size: 12px; color: #999; line-height: 1.7;">
                    将顶部导航栏、搜索框、侧边栏、弹出菜单等组件<br>改为半透明磨砂玻璃样式，保存后立即生效
                </div>
                <div style="margin-left: 26px; margin-top: 12px;">
                    <div style="font-size: 12px; color: #999; margin-bottom: 6px;">背景来源</div>
                    <select id="cfg-glassBg" style="width: 100%; padding: 8px 10px; font-size: 13px; border-radius: 8px;
                        border: 1px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.06); color: #fff;
                        outline: none; cursor: pointer; box-sizing: border-box;">
                        ${GLASS_BG_PRESETS.map(p => `<option value="${p.value}" style="background:#1c1c1e;color:#fff;">${p.label}</option>`).join('')}
                    </select>
                    <input type="url" id="cfg-glassBgCustom" placeholder="https://example.com/bg.jpg"
                        style="width: 100%; padding: 8px 10px; margin-top: 8px; font-size: 13px; border-radius: 8px;
                        border: 1px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.06); color: #fff;
                        outline: none; box-sizing: border-box; display: none;">
                </div>
            </div>

            <div style="margin-bottom: 24px;">
                <label style="display: flex; align-items: center; cursor: pointer; margin-bottom: 10px;">
                    <input type="checkbox" id="cfg-debug" ${CONFIG.debug ? 'checked' : ''} style="margin-right: 10px; transform: scale(1.2);">
                    <span>调试模式 (控制台详细日志)</span>
                </label>
            </div>

            <div style="display: flex; gap: 12px; justify-content: flex-end;">
                <button id="cfg-cancel" style="padding: 8px 22px; border: 1px solid rgba(255,255,255,0.2); background: transparent; color: #ccc; border-radius: 6px; cursor: pointer; font-size: 14px;">取消</button>
                <button id="cfg-save" style="padding: 8px 22px; border: none; background: #ff0000; color: #fff; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 600;">保存</button>
            </div>
        `;

        // 开启毛玻璃时，设置弹窗同样使用半透明磨砂玻璃样式
        if (CONFIG.frostedGlass) {
            overlay.style.background = 'rgba(0, 0, 0, 0.35)';
            dialog.style.background = 'rgba(28, 28, 30, 0.55)';
            dialog.style.backgroundImage = 'linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0) 45%)';
            dialog.style.backdropFilter = 'blur(20px) saturate(180%)';
            dialog.style.webkitBackdropFilter = 'blur(20px) saturate(180%)';
            dialog.style.border = '1px solid rgba(255, 255, 255, 0.18)';
            dialog.style.boxShadow = '0 20px 60px rgba(0, 0, 0, 0.35)';
        }
        overlay.style.pointerEvents = 'auto';
        overlay.appendChild(dialog);
        getPopupLayer().appendChild(overlay);

        // --- 按钮事件 ---
        dialog.querySelector('#cfg-cancel').addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

        // --- 毛玻璃背景来源联动（预设 / 自定义 URL）---
        const bgSelect = dialog.querySelector('#cfg-glassBg');
        const bgInput = dialog.querySelector('#cfg-glassBgCustom');
        const currentBg = CONFIG.glassBackground || '';
        const matchedPreset = GLASS_BG_PRESETS.find(p => p.value !== '__custom__' && p.value === currentBg);
        bgSelect.value = matchedPreset ? matchedPreset.value : '__custom__';
        bgInput.value = matchedPreset ? '' : currentBg;
        const syncBgState = () => {
            if (bgSelect.value === '__custom__') {
                bgInput.style.display = 'block';
                if (GLASS_BG_PRESETS.some(p => p.value === bgInput.value && p.value !== '__custom__')) bgInput.value = '';
            } else {
                bgInput.style.display = 'none';
            }
        };
        bgSelect.addEventListener('change', syncBgState);
        syncBgState();

        // --- 画质优先顺序（独立窗口设置，主弹窗只展示顺序摘要） ---
        let qualityOrderDraft = getQualityOrder();
        const orderSummary = dialog.querySelector('#cfg-quality-order-summary');
        const labelOfQuality = (id) => {
            const item = QUALITY_ORDER.find(q => q.id === id);
            return item ? item.label : id;
        };
        const updateOrderSummary = () => {
            orderSummary.textContent = qualityOrderDraft.map(labelOfQuality).join(' → ');
            orderSummary.title = orderSummary.textContent;
        };
        updateOrderSummary();

        // 独立设置窗口：打开时基于当前草稿副本调整，确定后写回，取消则不生效
        const openQualityOrderWindow = () => {
            const existing = document.getElementById('yt-tools-quality-order-overlay');
            if (existing) existing.remove();

            let draftOrder = qualityOrderDraft.slice();

            const subOverlay = document.createElement('div');
            subOverlay.id = 'yt-tools-quality-order-overlay';
            subOverlay.style.cssText = `
                position: fixed; inset: 0; background: rgba(0,0,0,0.5);
                z-index: 2147483647;
                pointer-events: auto; display: flex; align-items: center; justify-content: center;
                font-family: 'Segoe UI', Roboto, sans-serif;
            `;

            const subDialog = document.createElement('div');
            const glassStyle = CONFIG.frostedGlass
                ? `background: rgba(28,28,30,0.55);
                   -webkit-backdrop-filter: blur(20px) saturate(180%);
                   backdrop-filter: blur(20px) saturate(180%);
                   border: 1px solid rgba(255,255,255,0.18);
                   box-shadow: 0 20px 60px rgba(0,0,0,0.35);`
                : `background: #1c1c1e; border: 1px solid rgba(255,255,255,0.1);
                   box-shadow: 0 20px 60px rgba(0,0,0,0.5);`;
            subDialog.style.cssText = `
                color: #fff; border-radius: 12px; padding: 22px 24px;
                width: 380px; max-height: 80vh; overflow-y: auto; ${glassStyle}
            `;
            subDialog.innerHTML = `
                <div style="font-size: 17px; font-weight: 700; margin-bottom: 6px;">画质优先顺序</div>
                <div style="font-size: 12px; color: #999; margin-bottom: 14px;">越靠上优先级越高，自动选择时按此顺序依次尝试</div>
                <div id="cfg-quality-order" style="display: flex; flex-direction: column; gap: 4px;"></div>
                <div style="display: flex; align-items: center; justify-content: space-between; margin-top: 18px;">
                    <button id="cfg-quality-reset" style="padding: 5px 12px; font-size: 12px; border-radius: 6px;
                        border: 1px solid rgba(255,255,255,0.18); background: transparent; color: #bbb;
                        cursor: pointer;">恢复默认</button>
                    <div style="display: flex; gap: 10px;">
                        <button id="cfg-quality-cancel" style="padding: 7px 18px; font-size: 13px; border-radius: 6px;
                            border: 1px solid rgba(255,255,255,0.2); background: transparent; color: #ccc;
                            cursor: pointer;">取消</button>
                        <button id="cfg-quality-confirm" style="padding: 7px 18px; font-size: 13px; border-radius: 6px;
                            border: none; background: #ff0000; color: #fff; font-weight: 600;
                            cursor: pointer;">确定</button>
                    </div>
                </div>
            `;
            subOverlay.appendChild(subDialog);
            getPopupLayer().appendChild(subOverlay);

            const listEl = subDialog.querySelector('#cfg-quality-order');
            const btnBase = `width: 22px; height: 22px; padding: 0; font-size: 12px; line-height: 1;
                border-radius: 4px; border: 1px solid rgba(255,255,255,0.18); background: transparent;
                color: #ddd; cursor: pointer;`;
            const dim = 'opacity: 0.25; cursor: not-allowed;';
            const render = () => {
                listEl.innerHTML = draftOrder.map((id, idx) => {
                    const isFirst = idx === 0;
                    const isLast = idx === draftOrder.length - 1;
                    return `
                        <div style="display: flex; align-items: center; gap: 6px; padding: 4px 8px;
                            border-radius: 6px; background: rgba(255,255,255,0.03); font-size: 13px;">
                            <span style="width: 18px; color: #777; font-size: 11px; text-align: center;">${idx + 1}</span>
                            <span style="flex: 1;">${labelOfQuality(id)}</span>
                            <button data-act="up" data-idx="${idx}" ${isFirst ? 'disabled' : ''}
                                style="${btnBase}${isFirst ? dim : ''}" title="上移">↑</button>
                            <button data-act="down" data-idx="${idx}" ${isLast ? 'disabled' : ''}
                                style="${btnBase}${isLast ? dim : ''}" title="下移">↓</button>
                        </div>`;
                }).join('');
            };
            render();

            listEl.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-act]');
                if (!btn || btn.disabled) return;
                const idx = parseInt(btn.dataset.idx, 10);
                const target = btn.dataset.act === 'up' ? idx - 1 : idx + 1;
                if (isNaN(idx) || target < 0 || target >= draftOrder.length) return;
                const moved = draftOrder.splice(idx, 1)[0];
                draftOrder.splice(target, 0, moved);
                render();
            });

            subDialog.querySelector('#cfg-quality-reset').addEventListener('click', () => {
                draftOrder = QUALITY_ORDER.map(q => q.id);
                render();
            });
            subDialog.querySelector('#cfg-quality-cancel').addEventListener('click', () => subOverlay.remove());
            subDialog.querySelector('#cfg-quality-confirm').addEventListener('click', () => {
                qualityOrderDraft = draftOrder;
                updateOrderSummary();
                subOverlay.remove();
            });
            subOverlay.addEventListener('click', (e) => { if (e.target === subOverlay) subOverlay.remove(); });
        };

        dialog.querySelector('#cfg-quality-order-btn').addEventListener('click', openQualityOrderWindow);

        dialog.querySelector('#cfg-save').addEventListener('click', () => {
            CONFIG.setQuality = dialog.querySelector('#cfg-setQuality').checked;
            CONFIG.skipAds = dialog.querySelector('#cfg-skipAds').checked;
            CONFIG.convertSpeed = dialog.querySelector('#cfg-convertSpeed').checked;
            CONFIG.detectRegion = dialog.querySelector('#cfg-detectRegion').checked;
            CONFIG.showPopup = dialog.querySelector('#cfg-showPopup').checked;
            const posInput = dialog.querySelector('input[name="cfg-popup-pos"]:checked');
            if (posInput) CONFIG.popupPosition = posInput.value;
            CONFIG.debug = dialog.querySelector('#cfg-debug').checked;
            CONFIG.frostedGlass = dialog.querySelector('#cfg-frostedGlass').checked;
            CONFIG.glassBackground = bgSelect.value === '__custom__' ? bgInput.value.trim() : bgSelect.value;
            CONFIG.qualityOrder = normalizeQualityOrder(qualityOrderDraft);
            saveConfig();
            overlay.remove();
            // 毛玻璃为纯 CSS 样式，保存后立即生效，无需刷新页面
            if (CONFIG.frostedGlass) {
                applyFrostedGlass();
                logInfo('毛玻璃界面效果已启用。');
            } else {
                removeFrostedGlass();
                logInfo('毛玻璃界面效果已关闭。');
            }
            logInfo('设置已保存，部分功能需刷新页面生效。');
            logInfo('当前画质优先顺序:', describeQualityOrder());
        });

        // --- 显示自检：挂载完成后校验弹窗真实可见，异常时输出结构化诊断 ---
        // （用于定位"点击有日志、无报错、但看不到弹窗"类环境问题）
        setTimeout(() => {
            const el = document.getElementById('yt-tools-settings-overlay');
            if (!el || !el.isConnected) {
                console.error('[StarNol-Tools] 弹窗自检: 弹窗节点已被外部移除（可能被其他脚本或浏览器扩展清理）。');
                return;
            }
            const rect = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const layer = document.getElementById('yt-tools-popup-layer');
            const problems = [];
            if (!layer || !layer.isConnected) problems.push('挂载层已被移除');
            if (rect.width === 0 || rect.height === 0) problems.push(`弹窗尺寸为 ${Math.round(rect.width)}x${Math.round(rect.height)}`);
            if (cs.display === 'none') problems.push('display:none');
            if (cs.visibility === 'hidden') problems.push('visibility:hidden');
            if (cs.opacity === '0') problems.push('opacity:0');
            if (rect.left < -10 || rect.left > window.innerWidth + 10 ||
                rect.top < -10 || rect.top > window.innerHeight + 10) {
                problems.push(`弹窗位于视口外 (${Math.round(rect.left)}, ${Math.round(rect.top)})`);
            }
            if (problems.length) {
                console.error('[StarNol-Tools] 弹窗自检: 弹窗在 DOM 中但不可见 →', problems.join('；'));
                return;
            }
            const topEl = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
            if (topEl && !el.contains(topEl)) {
                console.warn('[StarNol-Tools] 弹窗自检: 弹窗已渲染，但屏幕中心被其他元素压住 →', topEl);
            } else {
                console.log('[StarNol-Tools] 弹窗自检: 显示正常。');
            }
        }, 120);
    }

    // 注册油猴菜单。
    // 注册本身必须兜底：某些管理器没有 GM_registerMenuCommand，
    // 若此处抛异常，后面所有功能（含弹窗）会整体死掉。
    // 菜单点击同样兜底：打开弹窗过程中任何意外只输出错误，不做静默失败。
    try {
        if (typeof GM_registerMenuCommand === 'function') {
            GM_registerMenuCommand('Tools 设置', () => {
                // 点击探针：用于区分“菜单回调根本没被触发”与“弹窗逻辑出错”
                console.log('[StarNol-Tools] 菜单已点击，正在打开设置弹窗…');
                try {
                    openSettingsPopup();
                } catch (e) {
                    console.error('[StarNol-Tools] 设置弹窗打开失败:', e);
                }
            });
        } else {
            console.warn('[StarNol-Tools] 当前脚本管理器不支持 GM_registerMenuCommand，设置菜单不可用。');
        }
    } catch (e) {
        console.error('[StarNol-Tools] 菜单注册失败:', e);
    }

    // ========== 统一日志函数 ==========
    const LOG_PREFIX = '[StarNol-Tools]';
    const log = (...args) => {
        if (CONFIG.debug) {
            console.log(LOG_PREFIX, ...args);
        }
    };

    // 重要信息：不受 debug 限制，始终输出
    const logInfo = (...args) => {
        console.log(
            `%c ${LOG_PREFIX} %c`,
            'color: white; background: #ff0000; padding: 2px 6px; border-radius: 3px; font-weight: bold;',
            '',
            ...args
        );
    };

    // 成功信息：绿色高亮
    const logSuccess = (label, value) => {
        console.log(
            `%c ${LOG_PREFIX} %c ${label}: %c${value}%c`,
            'color: white; background: #ff0000; padding: 2px 6px; border-radius: 3px; font-weight: bold;',
            '',
            'color: #40bfdfff; font-weight: bold; font-size: 13px;',
            ''
        );
    };

    // 警告：黄色
    const logWarn = (label, value) => {
        console.warn(
            `%c ${LOG_PREFIX} %c ${label}: %c${value}%c`,
            'color: white; background: #ff0000; padding: 2px 6px; border-radius: 3px; font-weight: bold;',
            '',
            'color: #e8a04b; font-weight: bold; font-size: 13px;',
            ''
        );
    };

    // 错误：红色
    const logError = (label, value) => {
        console.error(
            `%c ${LOG_PREFIX} %c ${label}: %c${value}%c`,
            'color: white; background: #ff0000; padding: 2px 6px; border-radius: 3px; font-weight: bold;',
            '',
            'color: #ff5f5f; font-weight: bold; font-size: 13px;',
            ''
        );
    };

    // ========== 模块一：画质选择 ==========

    let appliedQualityVideo = null;   // 已确认画质生效的视频 ID（看门狗据此停止干预，尊重后续手动调整）
    let premiumRequestedVideo = null; // 已发送 1080P Premium 请求的视频 ID
    let pendingQualityNotify = null;  // 待确认的画质变更 { key, from, target }，生效确认后弹窗并输出控制台变更日志

    /**
     * 获取当前视频 ID（用于判断新视频数据是否就绪）
     */
    function getVideoId(player) {
        try {
            if (typeof player.getVideoData !== 'function') return null;
            const data = player.getVideoData();
            return (data && data.video_id) ? data.video_id : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * 检测是否存在 1080P Premium（增强码率）画质
     * Premium 不是独立的 quality level（getAvailableQualityLevels 中仍显示为 hd1080），
     * 必须通过 getAvailableQualityData 的 qualityLabel 识别
     */
    function findPremium1080(player) {
        try {
            if (typeof player.getAvailableQualityData !== 'function') return null;
            const data = player.getAvailableQualityData() || [];
            return data.find(d => d && d.quality === 'hd1080'
                && typeof d.qualityLabel === 'string'
                && d.qualityLabel.toLowerCase().includes('premium')) || null;
        } catch (e) {
            return null;
        }
    }

    /**
     * 按用户配置的优先顺序依次尝试，确定当前视频可用的最高画质目标
     * 默认顺序: 原画 → 4K → 2K → 1080P Premium → 1080P → 720P → 480P → 360P → 240P → 144P
     * @returns {{id: string, label: string, formatId?: number} | null} 目标画质，null 表示均不可用
     */
    function pickBestQuality(player, availableQualities) {
        const premium = findPremium1080(player);
        for (const id of getQualityOrder()) {
            if (id === 'premium1080') {
                // Premium 仅在检测到增强码率格式时命中
                if (premium) return { id: 'hd1080', label: '1080P Premium', formatId: premium.formatId };
            } else if (availableQualities.includes(id)) {
                const item = QUALITY_ORDER.find(q => q.id === id);
                return { id, label: item ? item.label : id };
            }
        }
        return null;
    }

    /**
     * 单次画质保障检查
     * @returns {boolean} true = 画质已确认生效（或无更优选项），轮询可结束
     *                    false = 数据未就绪或设置尚未生效，需要继续轮询
     */
    function ensureQualityOnce(player) {
        if (typeof player.getAvailableQualityLevels !== 'function') {
            log('画质模块: 播放器 API 不可用。');
            return false;
        }

        const videoId = getVideoId(player);
        const availableQualities = player.getAvailableQualityLevels() || [];

        // 关键修复：切换视频初期，getAvailableQualityLevels 可能仅返回 ['auto']（新视频数据未就绪）
        // 或 getVideoData 尚无 videoId —— 此时绝不提前结束，必须继续等待真实画质列表
        const realLevels = availableQualities.filter(q => q !== 'auto');
        if (!videoId || realLevels.length === 0) {
            log('画质模块: 新视频数据/画质列表尚未就绪，继续等待...', availableQualities);
            return false;
        }

        log('画质模块: 可用画质:', availableQualities);

        // 从高到低依次尝试，选出可用的最高画质
        const target = pickBestQuality(player, availableQualities);
        if (!target) {
            log('🤷‍♂️ 可用画质均低于尝试列表。');
            return true;
        }

        const currentQuality = player.getPlaybackQuality();

        // 1080P Premium：每个视频发送一次携带 formatId 的设置请求以选中增强码率格式，
        // 之后按 hd1080 是否生效来验证（Premium 与普通 1080P 的 quality 值相同）
        if (target.formatId && premiumRequestedVideo !== videoId) {
            try {
                player.setPlaybackQualityRange(target.id, target.id, target.formatId);
            } catch (e) {
                // 旧版播放器不支持第三参数，退回普通设置
                player.setPlaybackQualityRange(target.id);
            }
            player.setPlaybackQuality(target.id);
            premiumRequestedVideo = videoId;
            pendingQualityNotify = { key: `${videoId}:${target.id}`, from: currentQuality, target: target.label };
            log(`画质模块: ${currentQuality} -> ${target.label}，已发送 Premium 设置请求，等待生效验证...`);
            return false;
        }

        if (currentQuality === target.id) {
            // 生效确认：标记该视频画质已完成，看门狗停止干预（尊重用户后续手动调整）
            appliedQualityVideo = videoId;
            // 若此前发送过设置请求（画质确实发生了变更），弹出右下角提示并输出控制台变更日志
            const notifyKey = `${videoId}:${target.id}`;
            if (pendingQualityNotify && pendingQualityNotify.key === notifyKey) {
                const fromQuality = pendingQualityNotify.from;
                pendingQualityNotify = null;
                let videoTitle = null;
                try {
                    const vd = player.getVideoData();
                    videoTitle = vd && vd.title ? vd.title : null;
                } catch (e) {}
                showQualityNotification(target.label, videoTitle);
                // 控制台变更日志（不受 debug 开关限制，始终输出）
                logSuccess('🎬 画质变更', `${fromQuality} → ${target.label}`);
            }
            log(`👍 当前画质 (${currentQuality}) 已是目标画质 (${target.label})。`);
            attachStateChangeListener(player);
            return true;
        }

        // 播放器 API 在部分状态（切流/广告/未就绪）下会抛异常，
        // 必须就地兜住，否则异常会中断脚本启动流程，导致后续弹窗与地区检测全部停摆
        try {
            player.setPlaybackQualityRange(target.id);
            player.setPlaybackQuality(target.id);
        } catch (e) {
            log('画质模块: 设置画质失败，稍后重试...', e && e.message);
            return false;
        }
        pendingQualityNotify = { key: `${videoId}:${target.id}`, from: currentQuality, target: target.label };
        log(`画质模块: ${currentQuality} -> ${target.label}，已发送设置请求，等待生效验证...`);
        return false;
    }

    /**
     * 常驻看门狗检查（每 2 秒执行一次，脚本启动后永不停止，单次开销极小）
     *
     * 只要当前视频的画质尚未确认生效，就会持续尝试设置 —— 彻底解决播放页刷新时
     * "有限次数轮询会话在播放器就绪前耗尽预算 → 功能永不触发"的问题：
     * 无论播放器初始化多慢、自动播放是否被浏览器阻止、事件时序如何错乱，
     * 画质最终都会被调整到最高可用档位
     */
    function ensureQualityWatchdogTick() {
        const player = document.getElementById('movie_player');
        if (!player || typeof player.getAvailableQualityLevels !== 'function') return;

        const videoId = getVideoId(player);
        if (!videoId) return;                        // 播放器尚未加载视频数据
        if (appliedQualityVideo === videoId) return; // 本视频画质已确认生效，不再干预

        attachStateChangeListener(player);
        ensureQualityOnce(player);
    }

    /**
     * 附加 onStateChange 监听器，用于在新视频开始播放后快速触发检查（250ms 内）
     */
    function attachStateChangeListener(player) {
        // 页面初始加载时 #movie_player 元素早于播放器 JS 出现，
        // 此时元素的 addEventListener 仍是原生方法，onStateChange 永远不会触发，
        // 且去重标记一旦写入会阻止 API 就绪后重新附加 —— 监听器将永久失效。
        // 因此 API 未就绪时直接返回、不设标记，等待看门狗稍后再次调用
        if (typeof player.getAvailableQualityLevels !== 'function') return;
        if (player.dataset.qualityListenerAttached === 'true') return;
        player.addEventListener('onStateChange', (state) => {
            if (state === 1) { // 1 = 正在播放
                log('▶️ 播放状态改变，立即检查画质...');
                // 250ms 后触发一次看门狗检查（快速反应，兜底由常驻看门狗保证）
                setTimeout(ensureQualityWatchdogTick, 250);
            }
        });
        player.dataset.qualityListenerAttached = 'true';
        log('画质模块: 事件监听器已附加。');
    }

    // ========== 模块二：详细统计信息网速换算 ==========

    // 换算后 MB/s 显示元素的唯一 ID（用于定位与清理）
    const CONVERTED_VALUE_ID = 'yt-speed-converter-mbps-display';
    // 天蓝色字体颜色（符合用户要求的天蓝色）
    const CONVERTED_VALUE_COLOR = '#87CEEB';

    /**
     * 将 Kbps 字符串转换为 MB/s 字符串
     * 换算公式: 1 MB/s = 8 * 1024 Kbps (按 1KB=1024B 标准换算)
     */
    function convertKbpsToMBps(kbpsString) {
        const kbps = parseInt(kbpsString, 10);
        if (isNaN(kbps)) return null;
        const mbps = kbps / 8 / 1024;
        return mbps.toFixed(2);
    }

    /**
     * 核心更新函数：根据原始网速节点，更新 MB/s 显示（独立 span，追加在行尾）
     * @param {HTMLElement} speedValueSpan - 显示原始 "XXXX Kbps" 的 span 元素
     */
    function updateSpeedDisplay(speedValueSpan) {
        if (!speedValueSpan) return;

        const originalText = speedValueSpan.textContent;
        const mbpsValue = convertKbpsToMBps(originalText);
        if (mbpsValue === null) return;

        // 查找已存在的显示元素，或新建一个
        let displayEl = document.getElementById(CONVERTED_VALUE_ID);

        if (!displayEl) {
            displayEl = document.createElement('span');
            displayEl.id = CONVERTED_VALUE_ID;
            displayEl.style.marginLeft = '8px';
            displayEl.style.color = CONVERTED_VALUE_COLOR;
            displayEl.style.fontWeight = 'bold';
            // 附加到整个 "Connection Speed" 行的末尾
            // speedValueSpan -> parent span -> parent div (the row)
            const row = speedValueSpan.parentElement && speedValueSpan.parentElement.parentElement;
            if (row) {
                row.appendChild(displayEl);
            } else {
                log('网速换算: 未找到 Connection Speed 行容器。');
                return;
            }
        }

        displayEl.textContent = `(${mbpsValue} MB/s)`;
    }

    /**
     * 当"详细统计信息"面板出现时，设置精准的内部观察者（只监听网速值变化）
     * @param {HTMLElement} panelNode - "详细统计信息"面板主元素
     */
    function setupSpeedObserver(panelNode) {
        // 1. 用 XPath 精准定位到 Connection Speed 标签 div
        const labelDivXpath = ".//div[text()='Connection Speed']";
        const labelDiv = document.evaluate(
            labelDivXpath, panelNode, null,
            XPathResult.FIRST_ORDERED_NODE_TYPE, null
        ).singleNodeValue;

        if (!labelDiv || !labelDiv.nextElementSibling) {
            log('网速换算: 未找到 Connection Speed 标签或数值容器。');
            return;
        }

        // 2. 定位到显示数值的 span（标签后第二级）
        const speedValueSpan = labelDiv.nextElementSibling.querySelector('span:nth-child(2)');

        if (speedValueSpan) {
            // 3. 立即执行一次，显示初始换算值
            updateSpeedDisplay(speedValueSpan);

            // 4. 创建只观察这个特定 span 文本变化的观察者（实时跟随 YouTube 更新网速）
            const speedObserver = new MutationObserver(() => {
                updateSpeedDisplay(speedValueSpan);
            });

            speedObserver.observe(speedValueSpan, {
                characterData: true, // 监视文本节点内容变化
                childList: true,     // 监视子节点（以防 YouTube 整体替换文本节点）
                subtree: true
            });

            // 5. 将观察者绑定到面板，面板关闭时可断开防止泄漏
            panelNode.speedObserver = speedObserver;
            log('网速换算: 已绑定 Connection Speed 实时观察者。');
        }
    }

    /**
     * 主观察者：监视"详细统计信息"面板的出现和消失
     */
    function setupMainObserver() {
        const targetNode = document.getElementById('movie_player');
        if (!targetNode) {
            setTimeout(setupMainObserver, 500);
            return;
        }

        const mainObserver = new MutationObserver((mutationsList) => {
            for (const mutation of mutationsList) {
                // 面板出现
                if (mutation.addedNodes.length > 0) {
                    mutation.addedNodes.forEach(node => {
                        if (node.nodeType === 1 && node.classList.contains('html5-video-info-panel')) {
                            log('网速换算: 详细统计面板出现，启动内部观察者。');
                            setupSpeedObserver(node);
                        }
                    });
                }
                // 面板关闭：断开观察者 + 移除显示元素（防残留与泄漏）
                if (mutation.removedNodes.length > 0) {
                    mutation.removedNodes.forEach(node => {
                        if (node.nodeType === 1 && node.classList.contains('html5-video-info-panel')) {
                            if (node.speedObserver) {
                                node.speedObserver.disconnect();
                                delete node.speedObserver;
                                log('网速换算: 面板已关闭，内部观察者已断开。');
                            }
                            const displayEl = document.getElementById(CONVERTED_VALUE_ID);
                            if (displayEl) displayEl.remove();
                        }
                    });
                }
            }
        });

        mainObserver.observe(targetNode, { childList: true });
        logInfo('网速单位换算模块已启动（XPath 精准定位 + 实时跟随）。');
    }

    /**
     * 对外初始化入口（兼容 CONFIG.convertSpeed 开关）
     */
    function initStatsObserver() {
        if (!CONFIG.convertSpeed) return;
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', setupMainObserver);
        } else {
            setupMainObserver();
        }
    }

    // ========== 模块三：地区 / IP / CDN 检测 ==========

    // 国家/地区代码映射表
    const countryMap = {
        "US": "美国", "TW": "台湾", "HK": "香港", "JP": "日本",
        "KR": "韩国", "GB": "英国", "SG": "新加坡", "CA": "加拿大",
        "AU": "澳大利亚", "IN": "印度", "DE": "德国", "FR": "法国",
        "RU": "俄罗斯", "BR": "巴西", "MY": "马来西亚", "TH": "泰国",
        "VN": "越南", "PH": "菲律宾", "ID": "印度尼西亚", "NL": "荷兰",
        "CN": "中国大陆 (送中)"
    };

    // 3.1 常规地区获取（同步快照）
    // 注意：ytcfg GL 与 #country-code 均为页面加载时固化的快照，
    // IP 变动（如切换 VPN 节点）后不会自动更新，需配合 IP 变动校验使用
    function getSyncRegion() {
        if (window.ytcfg && typeof window.ytcfg.get === 'function') {
            const gl = window.ytcfg.get('GL');
            if (gl) return gl;
        }
        const ccNode = document.getElementById('country-code');
        if (ccNode && ccNode.textContent.trim()) {
            return ccNode.textContent.trim();
        }
        return null;
    }

    // 3.2 备用地区获取 (/premium 实时网络请求，结果反映当前 IP)
    async function fallbackFetchRegion() {
        try {
            const response = await fetch('/premium', { headers: { 'accept-language': 'en-US,en;q=0.9' }, cache: 'no-store' });
            const text = await response.text();
            if (text.includes('www.google.cn')) return 'CN';
            const match = text.match(/"INNERTUBE_CONTEXT_GL"\s*:\s*"([^"]+)"/);
            if (match && match[1]) return match[1];
        } catch (error) {
            log('地区检测 fallback 出错:', error);
        }
        return null;
    }

    // 3.3 IP 获取（IPv4 + IPv6 双栈并行检测，各自独立超时，互不阻塞）
    // 浏览器/油猴环境下无法强制指定协议栈，只能通过访问仅解析对应 A/AAAA 记录的端点
    // 来迫使 DNS 返回单一地址族；任一栈可达即记录，不可达则标记为 null
    let cachedIpv4 = null, cachedIpv6 = null;

    // 使用 ipify 系列：api4 / api6 子域 DNS 只返回对应类型记录
    const IPV4_ENDPOINTS = ['https://api4.ipify.org?format=json', 'https://ipv4.icanhazip.com'];
    const IPV6_ENDPOINTS = ['https://api6.ipify.org?format=json', 'https://ipv6.icanhazip.com'];

    async function probeIp(endpoints, force = false) {
        for (const url of endpoints) {
            let timer = null;
            try {
                const ac = new AbortController();
                timer = setTimeout(() => ac.abort(), 5000);
                const resp = await fetch(url, { cache: 'no-store', signal: ac.signal });
                const text = await resp.text();
                // ipify 返回 { "ip": "x.x.x.x" }；icanhazip 直接返回纯文本 IP
                const trimmed = text.trim();
                const ipv4Match = trimmed.match(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
                if (ipv4Match) return ipv4Match[0];
                // IPv6 包含冒号，可能多段
                const ipv6Match = trimmed.match(/([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}/);
                if (ipv6Match) return ipv6Match[0];
                try {
                    const data = JSON.parse(trimmed);
                    if (data.ip && typeof data.ip === 'string' && data.ip.trim()) return data.ip.trim();
                } catch (e) {}
            } catch (e) { /* 该端点失败（含超时/无栈可达），尝试下一个 */ }
            finally { if (timer) clearTimeout(timer); }
        }
        return null;
    }

    /**
     * 获取当前网络出口 IP 的协议栈视图
     * @returns {{ ipv4: string|null, ipv6: string|null }} 任一栈可达即有值
     */
    async function fetchIpStack(force = false) {
        if (cachedIpv4 && cachedIpv6 && !force) return { ipv4: cachedIpv4, ipv6: cachedIpv6 };
        const [v4, v6] = await Promise.all([
            probeIp(IPV4_ENDPOINTS, force),
            probeIp(IPV6_ENDPOINTS, force),
        ]);
        cachedIpv4 = v4; cachedIpv6 = v6;
        return { ipv4: v4, ipv6: v6 };
    }

    // 兼容旧调用：返回 IPv4（优先）或 IPv6
    async function fetchIpAddress(force = false) {
        const stack = await fetchIpStack(force);
        return stack.ipv4 || stack.ipv6 || '获取失败';
    }

    // 3.3.1 IP 归属地查询（独立 IP 库查询，与 YouTube 分配地区无关）
    // 使用 ipwho.is（免费 HTTPS 接口，无需 API Key，支持 CORS）
    let ipLocationCache = {}; // { ip: 归属地字符串 }，按 IP 缓存避免重复请求

    function fetchIpGeolocation(ip) {
        return new Promise((resolve) => {
            if (!ip || ip === '获取失败') return resolve('');
            if (ipLocationCache[ip]) return resolve(ipLocationCache[ip]);

            GM_xmlhttpRequest({
                method: "GET",
                url: `https://ipwho.is/${encodeURIComponent(ip)}`,
                timeout: 8000,
                onload: function (response) {
                    try {
                        if (response.status !== 200) return resolve('');
                        const data = JSON.parse(response.responseText);
                        if (!data.success) return resolve('');
                        const parts = [];
                        if (data.country) parts.push(data.country);
                        if (data.region && data.region !== data.country) parts.push(data.region);
                        if (data.city && data.city !== data.region) parts.push(data.city);
                        // 运营商：优先 ISP / 组织名，查询不到则用 ASN 号替代
                        const conn = data.connection || {};
                        let provider = conn.isp || conn.org || conn.autonomous_organization || '';
                        if (!provider && conn.asn) provider = `AS${conn.asn}`;
                        const loc = provider ? `${parts.join(' · ')} [${provider}]` : parts.join(' · ');
                        ipLocationCache[ip] = loc;
                        resolve(loc);
                    } catch (e) {
                        resolve('');
                    }
                },
                onerror: function () {
                    resolve('');
                },
                ontimeout: function () {
                    resolve('');
                }
            });
        });
    }

    // 3.4 获取 YouTube CDN 节点 (含扩充版 IATA 字典)
    function getYouTubeCDN() {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: "GET",
                url: "https://redirector.googlevideo.com/report_mapping",
                onload: function (response) {
                    if (response.status !== 200) {
                        resolve("获取失败 (网络错误)");
                        return;
                    }
                    const text = response.responseText;
                    const match = text.match(/=>\s+([^\s]+)/);
                    if (!match) {
                        resolve("获取失败 (未知节点)");
                        return;
                    }

                    const nodeName = match[1];
                    const isIDC = text.includes('router');

                    let iataCode = "";
                    if (isIDC) {
                        iataCode = nodeName.substring(0, 3).toUpperCase();
                    } else {
                        const parts = nodeName.split('-');
                        iataCode = (parts.length > 1 ? parts[1] : nodeName).substring(0, 3).toUpperCase();
                    }

                    // 扩充版 IATA 三字码字典
                    const locMap = {
                        // 亚洲
                        "TPE": "台北", "KHH": "高雄", "TXG": "台中", "TWN": "台湾",
                        "HKG": "香港",
                        "NRT": "东京", "HND": "东京", "KIX": "大阪",
                        "ICN": "首尔",
                        "SIN": "新加坡",
                        "BKK": "曼谷",
                        "KUL": "吉隆坡",
                        "BOM": "孟买", "DEL": "新德里", "MAA": "金奈",
                        "MNL": "马尼拉", "CGK": "雅加达",
                        // 美洲
                        "LAX": "洛杉矶", "SJC": "圣何塞", "SFO": "旧金山", "SEA": "西雅图",
                        "ORD": "芝加哥", "JFK": "纽约", "EWR": "纽瓦克", "IAD": "华盛顿",
                        "MIA": "迈阿密", "DFW": "达拉斯", "ATL": "亚特兰大",
                        "YYZ": "多伦多", "YUL": "蒙特利尔",
                        "GRU": "圣保罗", "SCL": "圣地亚哥",
                        // 欧洲
                        "FRA": "法兰克福", "LHR": "伦敦", "CDG": "巴黎", "AMS": "阿姆斯特丹",
                        "MAD": "马德里", "MIL": "米兰", "MXP": "米兰", "DUB": "都柏林",
                        "ARN": "斯德哥尔摩", "WAW": "华沙", "ZRH": "苏黎世",
                        // 大洋洲
                        "SYD": "悉尼", "MEL": "墨尔本", "AKL": "奥克兰"
                    };

                    const location = locMap[iataCode] || iataCode;

                    if (isIDC) {
                        resolve(`直连机房 [${location}]`);
                    } else {
                        const cdnISP = nodeName.split('-')[0].toUpperCase();
                        resolve(`运营商缓存 [${cdnISP}] 位于 [${location}]`);
                    }
                },
                onerror: function () {
                    resolve("请求被拦截或出错");
                }
            });
        });
    }

    // 3.5 控制台输出（使用统一规范，双栈分别输出）
    async function logRegionInfo(regionCode, regionName, cdnInfo, ipStack) {
        // ipStack = { ipv4, ipv6 }：双栈并行检测的结果
        let ipv4 = null, ipv6 = null;
        if (ipStack && typeof ipStack === 'object') {
            ipv4 = ipStack.ipv4 || null;
            ipv6 = ipStack.ipv6 || null;
        } else if (typeof ipStack === 'string') {
            // 兼容旧调用（只传一个 IP 字符串）
            const isV6 = ipStack.includes(':');
            if (isV6) ipv6 = ipStack; else ipv4 = ipStack;
        }

        // IP 属地检测（优先主线）：有哪个 IP 就查哪个，分别输出
        const [locV4, locV6] = await Promise.all([
            ipv4 ? fetchIpGeolocation(ipv4) : Promise.resolve(null),
            ipv6 ? fetchIpGeolocation(ipv6) : Promise.resolve(null),
        ]);

        logInfo('📊 YouTube 检测信息汇总');

        // IP 检测块优先输出（先"送中"检测）
        logInfo('📡 当前 IP（IPv4/IPv6 双栈检测）');
        if (ipv4) {
            const label = locV4 ? `（${locV4}）` : '';
            logSuccess('  IPv4', `${ipv4}${label}`);
        } else {
            logWarn('  IPv4', '当前网络栈不可达或已禁用');
        }
        if (ipv6) {
            const label = locV6 ? `（${locV6}）` : '';
            logSuccess('  IPv6', `${ipv6}${label}`);
        } else {
            logWarn('  IPv6', '当前网络栈不可达或已禁用');
        }

        // 非 IP 的其他信息在后
        logInfo('🎬 YouTube 分配地区', `${regionName || '未知'} (${regionCode || '未知'})`);
        logSuccess('⚡ CDN 节点', cdnInfo || '获取失败');

        // 双栈不同出口时额外提示（可能暗示分流/隧道）
        if (ipv4 && ipv6 && locV4 && locV6 && locV4 !== locV6) {
            logWarn('⚠️ 双栈归属地不一致', 'IPv4 与 IPv6 出口可能分流或通过不同线路');
        }
    }

    // 3.6 弹窗显示逻辑（通用四角 Toast，支持多弹窗堆叠队列）

    // 全局弹窗注册表：同角落弹窗会按顺序堆叠，滑出后下方补位
    let activeToasts = [];
    const TOAST_GAP = 10; // 堆叠间隔（px）

    /**
     * 按角落重新布局所有弹窗
     * top 角：从顶部向下依次排（最新弹窗在最下方，远离边缘）
     * bottom 角：从底部向上依次排（最新弹窗在最上方，远离边缘）
     * 剩余弹窗补位时会通过 top transition 平滑移动
     */
    function relayoutToasts() {
        // 按角落分组
        const groups = {
            'top-left': [], 'top-right': [],
            'bottom-left': [], 'bottom-right': []
        };
        for (const entry of activeToasts) {
            // 刷新实际高度：窗口缩放可能导致文本换行，height 会变化
            try { entry.height = entry.element.offsetHeight || entry.height; } catch (e) {}
            if (groups[entry.corner]) groups[entry.corner].push(entry);
        }

        for (const corner of Object.keys(groups)) {
            const list = groups[corner];
            if (list.length === 0) continue;
            const isTop = corner.startsWith('top');
            const offsetV = 40; // 角落基础边距
            let cursor;

            if (isTop) {
                // 从顶部向下：cursor = offsetV，第 1 个 toast 的 top = cursor，cursor += height + gap
                cursor = offsetV;
                for (const entry of list) {
                    entry.element.style.top = `${cursor}px`;
                    cursor += entry.height + TOAST_GAP;
                }
            } else {
                // 从底部向上：cursor = window.innerHeight - offsetV，最后一个（最新）toast 的 top = cursor - height
                // 为避免依赖最后一个的 height，先算总堆叠高度
                let totalStackHeight = 0;
                for (const entry of list) {
                    totalStackHeight += entry.height;
                }
                totalStackHeight += TOAST_GAP * (list.length - 1);
                cursor = window.innerHeight - offsetV - totalStackHeight;
                for (const entry of list) {
                    entry.element.style.top = `${cursor}px`;
                    cursor += entry.height + TOAST_GAP;
                }
            }
        }
    }

    /**
     * 统一弹窗挂载层：所有弹窗都放进同一个顶层容器，
     * 避免被页面自身层叠上下文、背景图层或 backdrop-filter 造成的层叠问题遮挡
     */
    const POPUP_LAYER_ID = 'yt-tools-popup-layer';

    function getPopupLayer() {
        let layer = document.getElementById(POPUP_LAYER_ID);
        // 挂载到 <body>（符合 HTML 内容模型的通用做法）：
        // 此前挂在 <html> 上（</body> 之外的非法位置），在部分浏览器/扩展环境
        // （阅读模式、翻译扩展、打印样式等）会被视为非正文内容而不渲染，
        // 导致部分用户点击设置菜单后弹窗不显示。
        // 若容器被页面清理（SPA 重建 DOM），自动重建，保证弹窗永远有落点。
        if (!layer || !layer.isConnected) {
            layer = document.createElement('div');
            layer.id = POPUP_LAYER_ID;
            layer.style.cssText = `
                position: fixed !important; inset: 0 !important;
                z-index: 2147483647 !important;
                pointer-events: none !important;
                background: transparent !important;
                margin: 0 !important; padding: 0 !important;
            `;
            (document.body || document.documentElement).appendChild(layer);
            log('弹窗模块: 顶层容器已创建。');
        }
        return layer;
    }

    /**
     * 通用弹窗（按 CONFIG.popupPosition 显示在屏幕四角之一，滑入 → 停留 → 滑出）
     * 同角落多弹窗会自动堆叠，上方滑出后下方补位（平滑过渡）
     * @param {string} id - 弹窗元素 ID（同 ID 旧弹窗会被替换）
     * @param {string} html - 弹窗内容 HTML
     * @param {number} [duration=6000] - 停留时长（ms）
     */
    function showToast(id, html, duration = 6000) {
        const corner = CONFIG.popupPosition || 'bottom-right';
        const isTop = corner.startsWith('top');
        const isRight = corner.endsWith('right');
        const edgeProp = isRight ? 'right' : 'left';

        // 同 ID 弹窗：先从注册表移除并清除其 timeout，避免重复叠加
        const existingIdx = activeToasts.findIndex(e => e.id === id);
        if (existingIdx !== -1) {
            const existing = activeToasts[existingIdx];
            clearTimeout(existing.hideTimer);
            clearTimeout(existing.removeTimer);
            existing.element.remove();
            activeToasts.splice(existingIdx, 1);
        }

        const toast = document.createElement('div');
        toast.id = id;
        toast.innerHTML = html;
        // 开启毛玻璃时，弹窗本身也使用半透明磨砂玻璃样式
        const toastBg = CONFIG.frostedGlass
            ? `background: rgba(28, 28, 30, 0.55) !important;
               -webkit-backdrop-filter: blur(18px) saturate(180%) !important;
               backdrop-filter: blur(18px) saturate(180%) !important;
               box-shadow: 0 10px 36px rgba(0, 0, 0, 0.35) !important;`
            : `background-color: rgba(28, 28, 30, 0.95) !important;
               box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6) !important;`;
        toast.style.cssText = `
            position: fixed !important; ${toastBg}
            color: #ffffff !important; padding: 15px 25px !important; border-radius: 8px !important;
            font-size: 14px !important; z-index: 2147483647 !important;
            border: 1px solid rgba(255,255,255,0.12) !important;
            border-left: 4px solid #ff0000 !important;
            pointer-events: none !important;
            transition: top 0.5s cubic-bezier(0.25, 0.8, 0.25, 1),
                        left 0.5s cubic-bezier(0.25, 0.8, 0.25, 1),
                        right 0.5s cubic-bezier(0.25, 0.8, 0.25, 1) !important;
            margin: 0 !important; font-family: sans-serif !important; line-height: 1.5 !important;
        `;

        getPopupLayer().appendChild(toast);

        const rect = toast.getBoundingClientRect();
        const toastWidth = rect.width || 320;
        const toastHeight = rect.height || 70;
        const offsetH = 30;

        // 初始定位：先把 top 按堆叠队列计算好（由 relayoutToasts 负责），
        // 水平方向先藏在屏幕外，等 relayout 完成后再滑入
        const toastEntry = { element: toast, id, height: toastHeight, corner, hideTimer: null, removeTimer: null };
        activeToasts.push(toastEntry);
        relayoutToasts();

        // 水平贴边（滑入方向根据角落）
        const hiddenPos = `-${toastWidth + 50}px`;
        toast.style[edgeProp] = hiddenPos;

        setTimeout(() => {
            toast.style[edgeProp] = `${offsetH}px`;
        }, 100);

        // 全局 resize 监听（只注册一次，委托 relayoutToasts 处理所有弹窗）
        if (!showToast._resizeBound) {
            window.addEventListener('resize', () => {
                for (const cornerKey of ['bottom-left', 'bottom-right']) {
                    if (activeToasts.some(e => e.corner === cornerKey)) relayoutToasts();
                }
            });
            showToast._resizeBound = true;
        }

        // 倒计时结束：先滑出，动画完成后从注册表移除 + 重新布局
        toastEntry.hideTimer = setTimeout(() => {
            toast.style[edgeProp] = hiddenPos;
            toastEntry.removeTimer = setTimeout(() => {
                const idx = activeToasts.findIndex(e => e.id === id);
                if (idx !== -1) {
                    activeToasts.splice(idx, 1);
                }
                toast.remove();
                relayoutToasts(); // 让剩余弹窗平滑补位
            }, 600);
        }, duration);
    }

    // 3.6 地区弹窗
    function showNotification(regionCode, regionName, cdnInfo) {
        showToast('yt-region-notifier-starnol', `
            <div style="margin-bottom: 5px;">您当前访问的是来自 <b style="color:#ff4a4a; font-weight:bold;">${regionName}</b> 的 YouTube，欢迎使用~</div>
            <div style="font-size: 12px; color: #a1a1aa; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 5px;">节点流向: ${cdnInfo}</div>
        `);
    }

    /**
     * HTML 转义（用于视频标题等不可信文本）
     */
    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, s => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[s]));
    }

    /**
     * 画质自动切换成功的右下角提示弹窗（受 CONFIG.showPopup 开关控制）
     */
    function showQualityNotification(targetLabel, videoTitle) {
        if (!CONFIG.showPopup) return;
        const titleHtml = videoTitle
            ? `<div style="font-size: 12px; color: #a1a1aa; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 5px; max-width: 280px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(videoTitle)}</div>`
            : '';
        showToast('yt-quality-notifier-starnol', `
            <div>画质已自动切换至 <b style="color:#4ade80; font-weight:bold;">${targetLabel}</b></div>
            ${titleHtml}
        `, 4000);
    }

    // 3.7 核心判定与触发
    async function checkAndNotify(regionCode, ip, ipChanged = false) {
        if (location.pathname.startsWith('/shorts/')) return;
        if (!regionCode) return;

        const regionName = countryMap[regionCode] || regionCode;
        const cdnInfo = await getYouTubeCDN();

        logRegionInfo(regionCode, regionName, cdnInfo, ip);

        if (!CONFIG.showPopup) return;

        const today = new Date().toLocaleDateString();
        const lastDate = localStorage.getItem('yt_region_lastDate');
        const lastRegion = localStorage.getItem('yt_region_lastRegion');

        // 强制弹窗条件：
        // 1. CN (中国大陆) 归属地 —— 每次都弹，以示警告
        // 2. IP 发生变动 —— 地区可能已随之改变，需重新提示
        // 其他情况保持原有逻辑：每天同地区仅弹一次
        const forcePopup = (regionCode === 'CN') || ipChanged;
        if (forcePopup || today !== lastDate || regionCode !== lastRegion) {
            showNotification(regionCode, regionName, cdnInfo);
            // CN 或 IP 变动时不写入记忆，确保下次仍会弹窗
            if (!forcePopup) {
                localStorage.setItem('yt_region_lastDate', today);
                localStorage.setItem('yt_region_lastRegion', regionCode);
            }
        }
    }

    // 3.8 核心检测流程：IP 变动校验 + 地区获取
    // forceIpRefresh = true 时强制重新请求 IP（用于 SPA 页面导航后），
    // 一旦发现 IP 与上次不同，页面加载时固化的同步地区快照即视为过期，
    // 自动改走实时网络请求获取新地区，解决"IP 变动后地区信息不更新"的问题
    // 双栈逻辑：IPv4 与 IPv6 分别记录任一变动即视为 IP 整体变动
    let lastDetectedIpv4 = null, lastDetectedIpv6 = null;

    async function detectRegion(forceIpRefresh) {
        // ====== 第一步：IP 双栈检测（最优先） ======
        const ipStack = await fetchIpStack(forceIpRefresh);
        const currentIp = ipStack.ipv4 || ipStack.ipv6;

        const v4Changed = lastDetectedIpv4 !== null && ipStack.ipv4 !== lastDetectedIpv4;
        const v6Changed = lastDetectedIpv6 !== null && ipStack.ipv6 !== lastDetectedIpv6;
        const ipChanged = v4Changed || v6Changed;
        if (ipStack.ipv4 !== undefined) lastDetectedIpv4 = ipStack.ipv4;
        if (ipStack.ipv6 !== undefined) lastDetectedIpv6 = ipStack.ipv6;

        if (ipChanged) {
            const parts = [];
            if (v4Changed) parts.push(`IPv4 ${lastDetectedIpv4} → ${ipStack.ipv4}`);
            if (v6Changed) parts.push(`IPv6 ${lastDetectedIpv6} → ${ipStack.ipv6}`);
            log(`地区检测: 检测到 IP 变动 (${parts.join('；')})，同步地区快照已过期，重新通过网络获取...`);
        }

        // ====== 第二步：获取地区（fallbackFetchRegion 自带送中检测） ======
        // fallbackFetchRegion 请求 /premium：
        //   响应包含 www.google.cn → YouTube 判定为大陆 IP → 直接返回 'CN'
        //   否则解析 INNERTUBE_CONTEXT_GL 拿到 YouTube 分配的地区码
        let regionCode = null;
        if (ipChanged) {
            // IP 已变动：同步快照不可信，优先实时网络获取
            regionCode = await fallbackFetchRegion();
            if (!regionCode) {
                log('地区检测: 网络获取失败，退回同步快照（可能为旧值）。');
                regionCode = getSyncRegion();
            }
        } else {
            // IP 未变动：同步快照仍然有效，先试快照，不行再网络获取
            regionCode = getSyncRegion() || await fallbackFetchRegion();
        }

        if (!regionCode) {
            log('地区检测: 未能确定地区。');
            return;
        }

        await checkAndNotify(regionCode, ipStack, ipChanged);
    }

    // 3.9 轮询等待页面就绪后启动检测
    function waitForRegion(forceIpRefresh = false) {
        let attempts = 0;
        const timer = setInterval(async () => {
            attempts++;
            // 页面基本就绪（ytcfg 可用或 body 存在）即开始检测
            if ((window.ytcfg && typeof window.ytcfg.get === 'function') || document.body) {
                clearInterval(timer);
                await detectRegion(forceIpRefresh);
                return;
            }
            if (attempts > 10) {
                clearInterval(timer);
                await detectRegion(forceIpRefresh);
            }
        }, 200);
    }

    // ========== 模块四：广告处理 ==========

    let adSpeedApplied = false; // 当前不可跳过广告是否已加速（防止重复设置 / 重复日志）

    /**
     * 检查并处理广告（每 adCheckInterval 毫秒执行一次）
     * 1. 点击「跳过广告」按钮（兼容新旧两种样式）
     * 2. 关闭视频上方横幅广告
     * 3. 对不可跳过广告静音 + 16x 加速，让它光速结束
     */
    function handleAds() {
        // 1. 跳过广告按钮
        const skipButton = document.querySelector('.ytp-ad-skip-button-modern, .ytp-ad-skip-button');
        if (skipButton) {
            skipButton.click();
            logSuccess('🚫 广告已自动跳过', '');
            log('广告模块: 点击跳过广告按钮 (跳过)。');
            return;
        }

        // 2. 横幅广告关闭按钮
        const closeButton = document.querySelector('.ytp-ad-overlay-close-button');
        if (closeButton) {
            closeButton.click();
            logSuccess('🗙 横幅广告已关闭', '');
            log('广告模块: 关闭横幅广告。');
            return;
        }

        // 3. 加速不可跳过广告（.ad-showing 表示广告正在播放）
        const adVideo = document.querySelector('.ad-showing .html5-main-video');
        if (adVideo) {
            if (adVideo.muted !== true) adVideo.muted = true;
            if (adVideo.playbackRate !== 16) {
                adVideo.playbackRate = 16;
                logSuccess('⚡ 广告已加速播放', '16x (静音)');
                log('广告模块: 不可跳过广告已静音并加速至 16x。');
            }
            adSpeedApplied = true;
        } else if (adSpeedApplied) {
            adSpeedApplied = false;
            log('广告模块: 广告播放结束。');
        }
    }

    // ========== 模块五：YouTube 毛玻璃效果 ==========

    const GLASS_STYLE_ID = 'yt-tools-frosted-glass-style';

    // 毛玻璃样式表（依据 akile-glassmorphism 写法）：
    // 固定背景图/渐变层 + 半透明磨砂组件，深浅主题由 html[dark] 自动切换
    function buildFrostedGlassCss() {
        const rawBg = (CONFIG.glassBackground || '').trim();
        const safeBg = rawBg.replace(/["'()\\]/g, '');
        const bgPart = safeBg
            ? `background: url('${safeBg}') center / cover no-repeat fixed;`
            : `background: linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%);`;

        return `
        /* ===== YouTube 毛玻璃效果（YouTube Tools 注入） ===== */
        :root {
            --yt-tools-glass-blur: 18px;
            --yt-tools-glass-radius: 14px;
            --yt-tools-glass-chrome: rgba(255, 255, 255, 0.55);
            --yt-tools-glass-menu: rgba(255, 255, 255, 0.55);
            --yt-tools-glass-border: rgba(255, 255, 255, 0.35);
            --yt-tools-glass-shadow: 0 8px 32px rgba(0, 0, 0, 0.18);
            --yt-tools-nav-bg: rgba(255, 255, 255, 0.18);
            --yt-tools-guide-bg: rgba(255, 255, 255, 0.12);
            --yt-tools-panel-bg: rgba(255, 255, 255, 0.10);
            --yt-tools-item-selected: rgba(0, 0, 0, 0.07);
            --yt-tools-scrim: rgba(255, 255, 255, 0.45);
        }
        html[dark], html[dark="true"] {
            --yt-tools-glass-chrome: rgba(30, 30, 40, 0.45);
            --yt-tools-glass-menu: rgba(30, 30, 40, 0.45);
            --yt-tools-glass-border: rgba(255, 255, 255, 0.12);
            --yt-tools-glass-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
            --yt-tools-nav-bg: rgba(18, 18, 24, 0.30);
            --yt-tools-guide-bg: rgba(18, 18, 24, 0.18);
            --yt-tools-panel-bg: rgba(18, 18, 24, 0.16);
            --yt-tools-item-selected: rgba(255, 255, 255, 0.08);
            --yt-tools-scrim: rgba(0, 0, 0, 0.42);
        }

        /* ---------- 背景图层 ---------- */
        html, body {
            background: transparent !important;
            min-height: 100vh !important;
        }
        body::before {
            content: "";
            position: fixed;
            inset: 0;
            z-index: -2;
            pointer-events: none;
            ${bgPart}
        }
        body::after {
            content: "";
            position: fixed;
            inset: 0;
            z-index: -1;
            pointer-events: none;
            background: var(--yt-tools-scrim);
        }

        /* ---------- 页面容器透明化，露出背景图 ----------
           必须覆盖首页 / 视频页 / 搜索页的全部内容容器：
           否则顶栏与侧栏背后是不透明的纯色页面，模糊纯色 = 看不出毛玻璃 */
        ytd-app {
            --yt-spec-base-background: transparent !important;
            --yt-spec-raised-background: transparent !important;
            --yt-spec-elevated-base-background: transparent !important;
            --yt-spec-general-background-a: transparent !important;
            --yt-spec-general-background-b: transparent !important;
            --yt-spec-general-background-c: transparent !important;
            background: transparent !important;
        }
        #page-manager,
        #content.ytd-app,
        ytd-browse,
        ytd-rich-grid-renderer,
        ytd-two-column-browse-results-renderer,
        #contents.ytd-rich-grid-renderer,
        ytd-watch-flexy,
        ytd-watch-metadata,
        #columns,
        #primary,
        #primary-inner,
        #secondary,
        #secondary-inner,
        #related,
        ytd-comments,
        ytd-section-list-renderer,
        ytd-item-section-renderer,
        ytd-search,
        ytd-feed-filter-chip-bar-renderer,
        #chips.ytd-feed-filter-chip-bar-renderer,
        ytd-playlist-panel-renderer {
            background: transparent !important;
        }

        /* 顶部导航栏（设计令牌透明 + 半透明玻璃层 + 模糊） */
        #masthead-container,
        ytd-masthead {
            --yt-spec-base-background: transparent !important;
            --yt-spec-raised-background: transparent !important;
            --yt-spec-elevated-base-background: transparent !important;
            background: var(--yt-tools-nav-bg) !important;
            -webkit-backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
            backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
        }

        /* 左侧导航抽屉（展开态单独使用更低透明度，避免糊成纯色）
           注意：只作用于抽屉内部的内容容器，不能作用在 tp-yt-app-drawer 外壳上，
           因为外壳包住了全屏遮罩 scrim，加模糊会变成覆盖全页的灰雾 */
        tp-yt-app-drawer#guide #contentContainer,
        #guide-content,
        #guide-inner-content,
        #guide-wrapper,
        ytd-guide-renderer,
        ytd-mini-guide-renderer {
            --yt-spec-base-background: transparent !important;
            --yt-spec-raised-background: transparent !important;
            --yt-spec-elevated-base-background: transparent !important;
            --yt-spec-general-background-a: transparent !important;
            background: var(--yt-tools-guide-bg) !important;
            -webkit-backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
            backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
        }

        /* 抽屉外壳与全屏遮罩保持透明、无模糊，收起后不残留任何覆盖层 */
        tp-yt-app-drawer#guide,
        #guide,
        tp-yt-app-drawer#guide #scrim,
        #guide #scrim {
            background: transparent !important;
            background-color: transparent !important;
            -webkit-backdrop-filter: none !important;
            backdrop-filter: none !important;
            box-shadow: none !important;
        }

        /* 抽屉内部容器一并透明，防止多层背景叠加成不透明 */
        #guide-content #background,
        #guide-content #guide-inner-content,
        #guide-inner-content #background,
        #guide-wrapper #background,
        ytd-guide-renderer #background {
            background: transparent !important;
            background-color: transparent !important;
        }

        /* 顶栏底边描边 */
        #masthead-container,
        ytd-masthead {
            border-bottom: 1px solid var(--yt-tools-glass-border) !important;
        }

        /* 玻璃高光：顶部细微渐变，让面板读起来像磨砂玻璃而不只是半透明色块 */
        #masthead-container,
        ytd-masthead,
        #guide-inner-content {
            background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0) 72%) !important;
        }

        /* 兜底：清除组件内部残留的不透明背景层 */
        #masthead-container #background,
        ytd-masthead #background,
        #masthead-container #masthead,
        #masthead-container #container,
        ytd-masthead #container,
        #masthead-container > ytd-masthead,
        #guide-content #background {
            background: transparent !important;
            background-color: transparent !important;
        }

        /* 搜索框 */
        ytd-searchbox #container.ytd-searchbox,
        #search-icon-legacy {
            --yt-spec-base-background: var(--yt-tools-glass-chrome) !important;
            background-color: var(--yt-tools-glass-chrome) !important;
            -webkit-backdrop-filter: blur(12px) !important;
            backdrop-filter: blur(12px) !important;
        }

        /* 对话框 / 弹出菜单 / 下拉建议（卡片级毛玻璃：半透明 + 模糊 + 描边 + 圆角 + 投影） */
        tp-yt-paper-dialog,
        ytd-multi-page-menu-renderer,
        ytd-menu-popup-renderer,
        ytd-search-suggestion-renderer,
        tp-yt-paper-listbox,
        ytd-engagement-panel-section-list-renderer {
            --yt-spec-menu-background: transparent !important;
            --yt-spec-base-background: transparent !important;
            --yt-spec-elevated-base-background: transparent !important;
            --yt-spec-raised-background: transparent !important;
            background: var(--yt-tools-glass-menu) !important;
            -webkit-backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
            backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
            border: 1px solid var(--yt-tools-glass-border) !important;
            border-radius: var(--yt-tools-glass-radius) !important;
            box-shadow: var(--yt-tools-glass-shadow) !important;
            background-clip: padding-box !important;
        }

        /* 播放列表 / 合集面板（展开态）：外层卡片做玻璃，内部列表透明避免叠加变纯色 */
        ytd-playlist-panel-renderer,
        ytd-playlist-panel-renderer #container {
            --yt-spec-base-background: transparent !important;
            --yt-spec-raised-background: transparent !important;
            --yt-spec-elevated-base-background: transparent !important;
            --yt-spec-elevated-raised-background: transparent !important;
            --yt-spec-general-background-a: transparent !important;
            --yt-spec-general-background-b: transparent !important;
            --yt-spec-general-background-c: transparent !important;
            background: var(--yt-tools-panel-bg) !important;
            -webkit-backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
            backdrop-filter: blur(var(--yt-tools-glass-blur)) saturate(180%) !important;
            border: 1px solid var(--yt-tools-glass-border) !important;
            border-radius: var(--yt-tools-glass-radius) !important;
            box-shadow: var(--yt-tools-glass-shadow) !important;
        }
        ytd-playlist-panel-renderer #header,
        ytd-playlist-panel-renderer #items,
        ytd-playlist-panel-renderer #contents {
            background: transparent !important;
            background-color: transparent !important;
        }

        /* 列表内的视频项统一融入整块玻璃：去掉每项独立的底色/边框/圆角/投影 */
        ytd-playlist-panel-video-renderer,
        ytd-playlist-panel-video-renderer #container,
        ytd-playlist-panel-video-renderer #wrapper,
        ytd-playlist-panel-video-renderer #media-item {
            --yt-spec-base-background: transparent !important;
            --yt-spec-raised-background: transparent !important;
            --yt-spec-elevated-base-background: transparent !important;
            background: transparent !important;
            background-color: transparent !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
        }

        /* 仅保留当前播放项的轻微高亮，作为整体列表内的定位提示 */
        ytd-playlist-panel-video-renderer[selected],
        ytd-playlist-panel-video-renderer[selected] #container,
        ytd-playlist-panel-video-renderer[selected] #media-item {
            background: var(--yt-tools-item-selected) !important;
        }

        /* 播放器底部控制栏 / 顶部标题层：纯透明，完全露出视频画面，不加任何底色与模糊 */
        .ytp-gradient-top,
        .ytp-gradient-bottom {
            background-image: none !important;
        }
        .ytp-chrome-bottom,
        .ytp-chrome-top {
            background: transparent !important;
            background-color: transparent !important;
            background-image: none !important;
            -webkit-backdrop-filter: none !important;
            backdrop-filter: none !important;
            box-shadow: none !important;
        }

        /* 齿轮按钮打开的设置菜单 / 右键菜单 / 提示气泡：保持毛玻璃卡片效果（不受上面透明化影响） */
        .ytp-popup,
        .ytp-settings-menu,
        .ytp-contextmenu,
        .ytp-tooltip {
            background-color: var(--yt-tools-glass-menu) !important;
            -webkit-backdrop-filter: blur(16px) saturate(180%) !important;
            backdrop-filter: blur(16px) saturate(180%) !important;
            border-radius: 10px !important;
            border: 1px solid var(--yt-tools-glass-border) !important;
        }

        /* 详细统计信息面板 */
        .html5-video-info-panel {
            --yt-spec-base-background: var(--yt-tools-glass-menu) !important;
            background-color: var(--yt-tools-glass-menu) !important;
            -webkit-backdrop-filter: blur(18px) saturate(180%) !important;
            backdrop-filter: blur(18px) saturate(180%) !important;
            border-radius: 10px !important;
            border: 1px solid var(--yt-tools-glass-border) !important;
        }

        /* 迷你播放器 */
        ytd-miniplayer {
            --yt-spec-base-background: var(--yt-tools-glass-chrome) !important;
            background-color: var(--yt-tools-glass-chrome) !important;
            -webkit-backdrop-filter: blur(18px) saturate(180%) !important;
            backdrop-filter: blur(18px) saturate(180%) !important;
        }
    `;
    }

    function applyFrostedGlass() {
        let style = document.getElementById(GLASS_STYLE_ID);
        if (!style) {
            style = document.createElement('style');
            style.id = GLASS_STYLE_ID;
            (document.head || document.documentElement).appendChild(style);
            log('毛玻璃模块: 样式表已注入。');
        }
        // 每次应用时重建样式表，使背景来源修改后立即生效
        style.textContent = buildFrostedGlassCss();
    }

    function removeFrostedGlass() {
        const el = document.getElementById(GLASS_STYLE_ID);
        if (el) el.remove();
        log('毛玻璃模块: 样式表已移除。');
    }

    // ========== 脚本主入口 ==========
    // 启动阶段的安全执行包装：单个模块初始化异常不得中断后续模块，
    // 否则前一个模块抛错会让地区检测与弹窗整体停摆（表现为"所有弹窗都没了"）
    function safeRun(name, fn) {
        try {
            fn();
        } catch (e) {
            console.error(`${LOG_PREFIX} ${name} 初始化失败:`, e);
        }
    }

    logInfo('脚本启动成功！', `v5.4.1`);

    // --- 启动画质选择功能 ---
    if (CONFIG.setQuality) {
        logInfo('自动最高画质已启用，尝试顺序:', describeQualityOrder());
        // 常驻看门狗：每 2 秒检查一次，直到当前视频画质确认生效为止（解决刷新页面不触发问题）
        setInterval(ensureQualityWatchdogTick, 2000);
        safeRun('自动最高画质', ensureQualityWatchdogTick); // 首次加载立即执行
        window.addEventListener('yt-navigate-finish', () => {
            log('--- 页面导航完成，立即检查画质 ---');
            safeRun('自动最高画质', ensureQualityWatchdogTick);
        });
    }

    // --- 启动广告处理功能 ---
    if (CONFIG.skipAds) {
        logInfo('广告自动处理已启用，检查频率:', `${CONFIG.adCheckInterval}ms`);
        setInterval(handleAds, CONFIG.adCheckInterval);
        safeRun('广告自动处理', handleAds); // 首次立即执行
    }

    // --- 启动毛玻璃界面效果 ---
    if (CONFIG.frostedGlass) {
        safeRun('毛玻璃界面效果', applyFrostedGlass);
        logInfo('毛玻璃界面效果已启用。');
    }

    // --- 启动统计信息网速换算功能 ---
    safeRun('网速换算', initStatsObserver);

    // --- 启动地区 / IP / CDN 检测功能 ---
    if (CONFIG.detectRegion) {
        logInfo('地区/IP/CDN 检测功能已启用。');
        // SPA 页面导航后强制重新请求 IP，校验是否发生变动（如切换 VPN 节点）
        window.addEventListener('yt-navigate-finish', () => {
            waitForRegion(true);
        });
        waitForRegion(false); // 首次加载时执行
    }

})();
