// ==UserScript==
// @name         Akile Console 毛玻璃卡片美化
// @namespace    https://akile.ai/
// @version      1.2.0
// @description  在 akile.ai/console 后台将卡片样式改为毛玻璃效果，支持自定义远程背景图片与昼夜主题切换
// @author       StarNol
// @match        https://akile.ai/console*
// @match        https://*.akile.ai/console*
// @run-at       document-start
// @grant        GM_addStyle
// ==/UserScript==

(function () {
    'use strict';

    /* ============================================================
     *  配置区：远程网页背景图片地址（留空使用默认渐变）
     * ============================================================ */
    const REMOTE_BACKGROUND_IMAGE = 'https://www.cloudewl.cn/view.php/a79578277c6ab8cf7dbfb46a749a976f.jpg'; // 例: 'https://example.com/bg.jpg'
    /* ============================================================ */

    // 毛玻璃参数
    const GLASS_CONFIG = {
        blur: 16,                          // 模糊强度 (px)
        bgAlphaLight: 0.55,                // 亮色卡片背景透明度
        bgAlphaDark: 0.45,                 // 暗色卡片背景透明度
        borderLight: 'rgba(255,255,255,0.35)',
        borderDark: 'rgba(255,255,255,0.12)',
        borderRadius: '16px',
        shadowLight: '0 8px 32px rgba(0,0,0,0.18)',
        shadowDark: '0 8px 32px rgba(0,0,0,0.45)'
    };

    // 卡片选择器：仅匹配明显的卡片/面板/纸张容器，排除其内部 header/body/footer 等子块避免重复模糊
    // 排除 .user-header-card 让顶栏统一不被毛玻璃化
    const CARD_SELECTORS = [
        // 通用命名
        '[class*="card" i]:not(.user-header-card):not([class*="card-header" i]):not([class*="card-body" i]):not([class*="card-footer" i]):not([class*="card-title" i]):not([class*="card-actions" i]):not([class*="cardio" i])',
        '[class*="panel" i]:not(.user-header-card):not([class*="panel-header" i]):not([class*="panel-body" i]):not([class*="panel-footer" i])',
        '[class*="paper" i]:not(.user-header-card):not([class*="paper-header" i])',
        '[class*="surface" i]:not(.user-header-card):not([class*="surface-inner" i])',
        // Akile dashboard 显式类名
        '.dashboard-card:not(.user-header-card)',
        '.dashboard-card-heading:not(.user-header-card)',
        '.dashboard-spend-panel-heading:not(.user-header-card)',
        '.dashboard-spend-panel-content:not(.user-header-card)',
        '.dashboard-card-content:not(.user-header-card)',
        '.dashboard-card-body:not(.user-header-card)',
        '.dashboard-panel:not(.user-header-card)',
        '.dashboard-stat:not(.user-header-card)',
        '.dashboard-stat-card:not(.user-header-card)',
        // Server 列表底部操作栏（toggle 激活状态）
        '.server-list-bottom-action-bar.is-toggled',
        // 服务器状态卡（CPU/内存/网络/流量）
        '.status-card',
        '.chart-card',
        '.cpu-card',
        '.memory-card',
        '.network-card',
        '.traffic-card',
        // 流量卡的 card-content（独立结构时直接应用毛玻璃）
        '.card-content'
    ].join(',');

    // 主题检测：监听站点自有的 dark 类 / data-theme / arco-theme 等多种属性
    function detectTheme() {
        const html = document.documentElement;
        const body = document.body;
        const darkKeywords = ['dark', 'theme-dark', 'night', 'moon', 'black'];
        const themeAttrs = [
            'data-theme', 'theme', 'data-color-mode',
            'arco-theme', 'data-arco-theme', 'data-mode',
            'data-color-scheme', 'color-scheme'
        ];
        const darkValues = ['dark', 'night', 'moon', 'black'];
        const checkEl = (el) => {
            if (!el) return false;
            const cls = (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className) || '';
            const clsLower = String(cls).toLowerCase();
            if (darkKeywords.some(k => clsLower.includes(k))) return true;
            for (const attr of themeAttrs) {
                const val = (el.getAttribute(attr) || '').toLowerCase();
                if (darkValues.includes(val)) return true;
            }
            return false;
        };
        return (checkEl(html) || checkEl(body)) ? 'dark' : 'light';
    }

    // 注入全部样式（CSS 变量 + 背景 + 卡片 + 导航）
    function injectStyles() {
        let style = document.getElementById('akile-glass-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'akile-glass-style';
        }
        const parent = document.head || document.documentElement;
        // 每次注入时重新挂到末尾，确保覆盖站点后加载的样式表
        if (style.parentNode !== parent || parent.lastChild !== style) {
            parent.appendChild(style);
        }
        const bgPart = REMOTE_BACKGROUND_IMAGE
            ? `background: url('${REMOTE_BACKGROUND_IMAGE}') center/cover no-repeat fixed;`
            : `background: linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%);`;

        style.textContent = `
            :root {
                --akile-glass-blur: ${GLASS_CONFIG.blur}px;
                --akile-glass-radius: ${GLASS_CONFIG.borderRadius};
                --akile-glass-bg: rgba(255, 255, 255, ${GLASS_CONFIG.bgAlphaLight});
                --akile-glass-border: ${GLASS_CONFIG.borderLight};
                --akile-glass-shadow: ${GLASS_CONFIG.shadowLight};
                --akile-nav-bg: rgba(255, 255, 255, 0.18);
            }
            :root[data-akile-theme="dark"] {
                --akile-glass-bg: rgba(30, 30, 40, ${GLASS_CONFIG.bgAlphaDark});
                --akile-glass-border: ${GLASS_CONFIG.borderDark};
                --akile-glass-shadow: ${GLASS_CONFIG.shadowDark};
                --akile-nav-bg: rgba(20, 20, 30, 0.35);
            }

            /* 背景层 */
            html, body {
                min-height: 100vh !important;
                margin: 0 !important;
                background: transparent !important;
            }
            body::before {
                content: "";
                position: fixed;
                inset: 0;
                z-index: -2;
                pointer-events: none;
                ${bgPart}
            }

            /* 主要容器透明化以露出背景 */
            #app, #root, main,
            [class*="layout" i]:not(header):not(nav):not(footer),
            [class*="wrapper" i]:not(header):not(nav):not(footer) {
                background: transparent !important;
            }

            /* 顶级导航栏毛玻璃：仅作用于 body 直接子级或带 layout/top 标识的 header/nav */
            body > header,
            body > nav,
            body > footer,
            header[class*="layout" i],
            header[class*="top" i],
            header[class*="app" i],
            nav[class*="layout" i],
            nav[class*="top" i],
            nav[class*="app" i],
            footer[class*="layout" i] {
                background: var(--akile-nav-bg) !important;
                backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                -webkit-backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                border-bottom: 1px solid var(--akile-glass-border) !important;
            }

            /* 卡片毛玻璃效果 */
            ${CARD_SELECTORS} {
                background: var(--akile-glass-bg) !important;
                backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                -webkit-backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                border: 1px solid var(--akile-glass-border) !important;
                border-radius: var(--akile-glass-radius) !important;
                box-shadow: var(--akile-glass-shadow) !important;
                background-clip: padding-box !important;
            }

            /* 卡片内部标题/小框去除独立背景与边框，与父卡片玻璃背景融合 */
            .dashboard-card-header,
            .dashboard-spend-panel,
            .dashboard-spend-panel-heading,
            .dashboard-spend-panel-header,
            .dashboard-card-content,
            .dashboard-card-body,
            .dashboard-spend-panel-content,
            [class*="card-header" i],
            [class*="panel-heading" i],
            [class*="panel-header" i],
            /* 仅当 card-content 嵌套在 status-card 内时透明，避免覆盖独立 card-content */
            .status-card .card-content,
            .chart-card .card-content,
            [class*="panel-content" i] {
                background: transparent !important;
                border: none !important;
                box-shadow: none !important;
                border-radius: 0 !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
        `;
    }

    let lastTheme = null;
    function applyThemeIfChanged() {
        const cur = detectTheme();
        if (cur !== lastTheme) {
            lastTheme = cur;
            document.documentElement.setAttribute('data-akile-theme', cur);
        }
    }

    function init() {
        injectStyles();
        // 初始化主题
        lastTheme = detectTheme();
        document.documentElement.setAttribute('data-akile-theme', lastTheme);

        // 监听 html/body 的任意属性变化（不限定 class/data-theme）以响应站点主题切换
        const themeObserver = new MutationObserver(applyThemeIfChanged);
        themeObserver.observe(document.documentElement, { attributes: true });

        const attachBodyObserver = () => {
            if (!document.body) return false;
            themeObserver.observe(document.body, { attributes: true });
            return true;
        };
        if (!attachBodyObserver()) {
            new MutationObserver((_, obs) => {
                if (attachBodyObserver()) obs.disconnect();
            }).observe(document.documentElement, { childList: true });
        }

        // 定时兜底：每秒检测一次主题，覆盖 MutationObserver 监听不到的方式（如 JS 内部状态切换）
        setInterval(applyThemeIfChanged, 1000);

        // head 加载后重新注入一次（防止被站点样式表覆盖）
        const headObserver = new MutationObserver(() => injectStyles());
        if (document.head) {
            headObserver.observe(document.head, { childList: true, subtree: false });
        }
    }

    if (document.head) {
        init();
    } else {
        new MutationObserver((_, obs) => {
            if (document.head) { obs.disconnect(); init(); }
        }).observe(document.documentElement, { childList: true });
    }
})();
