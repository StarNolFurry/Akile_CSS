// ==UserScript==
// @name         Akile Console 毛玻璃卡片美化
// @namespace    https://akile.ai/
// @version      1.3.1
// @description  在 akile.ai/console 后台将卡片样式改为毛玻璃效果，支持自定义远程背景图片与昼夜主题切换
// @author       StarNol
// @match        https://akile.ai/*
// @run-at       document-start
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
    'use strict';

    /* ============================================================
     *  配置区：默认背景图片地址（留空使用默认渐变）
     *  可通过油猴菜单 "Setting - 背景图片" 实时修改，无需编辑脚本
     * ============================================================ */
    const DEFAULT_BACKGROUND_IMAGE = 'https://www.cloudewl.cn/view.php/a79578277c6ab8cf7dbfb46a749a976f.jpg';

    // 背景预设：菜单中的快捷选项
    const BG_PRESETS = [
        { label: '默认渐变背景', value: '' },
        { label: '作者图片', value: 'https://www.cloudewl.cn/view.php/a79578277c6ab8cf7dbfb46a749a976f.jpg' },
        { label: '随机福瑞', value: 'https://api.furry.ist/furry-img/' },
        { label: '每日bing', value: 'https://uapis.cn/api/v1/image/bing-daily' },
        { label: '自定义图片', value: '__custom__' }
    ];

    // URL 白名单：首页与购买页面（含语言前缀，如 /zh-cn/shop/server）不生效
    function isTargetUrl() {
        const segments = location.pathname.split('/').filter(Boolean);
        // 根路径
        if (segments.length === 0) return false;
        // 语言前缀首页，如 /zh-cn、/en
        if (segments.length === 1 && /^[a-z]{2}(-[a-z]{2,4})?$/i.test(segments[0])) return false;
        // 购买页面，如 /shop、/zh-cn/shop/server
        if (segments.includes('shop')) return false;
        return true;
    }

    // 读取背景图片：
    // - 未设置过（null）→ 使用默认图片
    // - 显式设置为空字符串 → 使用渐变背景
    // - 显式设置为 URL → 使用该 URL
    function getBackgroundImage() {
        if (typeof GM_getValue !== 'function') {
            return DEFAULT_BACKGROUND_IMAGE;
        }
        const saved = GM_getValue('akile_bg_image', null);
        if (saved === null) {
            // 从未设置过，使用默认图片
            return DEFAULT_BACKGROUND_IMAGE;
        }
        // 用户显式设置（空字符串表示用渐变）
        return saved;
    }

    // 油猴菜单：设置背景图片（毛玻璃弹窗）
    function setBackgroundImage() {
        showBackgroundModal();
    }

    // 毛玻璃模态框：居中显示，自适应明暗主题
    function showBackgroundModal() {
        // 防止重复打开
        if (document.getElementById('akile-bg-modal')) return;

        const current = getBackgroundImage();

        // 遮罩层
        const overlay = document.createElement('div');
        overlay.id = 'akile-bg-modal';
        overlay.setAttribute('data-akile-theme', document.documentElement.getAttribute('data-akile-theme') || 'light');

        // 亮色/暗色主题判断
        const isDark = overlay.getAttribute('data-akile-theme') === 'dark';

        // 模态框样式（毛玻璃，自适应明暗）
        overlay.style.cssText = `
            position: fixed !important;
            inset: 0 !important;
            z-index: 2147483647 !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
            background: rgba(0, 0, 0, 0.35) !important;
            backdrop-filter: blur(4px) !important;
            -webkit-backdrop-filter: blur(4px) !important;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif !important;
        `;

        // 弹窗容器
        const modal = document.createElement('div');
        modal.style.cssText = `
            width: min(440px, 90vw) !important;
            padding: 24px !important;
            border-radius: 16px !important;
            background: var(--akile-glass-bg, rgba(255,255,255,0.55)) !important;
            backdrop-filter: blur(20px) saturate(180%) !important;
            -webkit-backdrop-filter: blur(20px) saturate(180%) !important;
            border: 1px solid var(--akile-glass-border, rgba(255,255,255,0.35)) !important;
            box-shadow: 0 12px 40px rgba(0,0,0,0.25) !important;
            color: ${isDark ? '#fff' : '#1a1a1a'} !important;
            box-sizing: border-box !important;
            animation: akileModalIn 0.18s ease-out !important;
        `;

        // 标题
        const title = document.createElement('div');
        title.textContent = '背景图片设置';
        title.style.cssText = `
            font-size: 17px !important;
            font-weight: 600 !important;
            margin-bottom: 6px !important;
            color: ${isDark ? '#fff' : '#1a1a1a'} !important;
            line-height: 1.4 !important;
        `;

        // 描述
        const desc = document.createElement('div');
        desc.textContent = '选择预设或自定义图片 URL';
        desc.style.cssText = `
            font-size: 13px !important;
            opacity: 0.7 !important;
            margin-bottom: 12px !important;
            color: ${isDark ? '#fff' : '#1a1a1a'} !important;
            line-height: 1.5 !important;
        `;

        // 预设选择框
        const select = document.createElement('select');
        select.style.cssText = `
            width: 100% !important;
            padding: 10px 12px !important;
            font-size: 14px !important;
            border-radius: 10px !important;
            border: 1px solid ${isDark ? 'rgba(255,255,255,0.18)' : 'rgba(128,128,128,0.3)'} !important;
            background: ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)'} !important;
            color: ${isDark ? '#fff' : '#1a1a1a'} !important;
            box-sizing: border-box !important;
            outline: none !important;
            font-family: inherit !important;
            cursor: pointer !important;
            appearance: none !important;
            -webkit-appearance: none !important;
            background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='${isDark ? '%23ffffff' : '%23333333'}'><path d='M6 8L2 4h8z'/></svg>") !important;
            background-repeat: no-repeat !important;
            background-position: right 12px center !important;
            padding-right: 32px !important;
        `;
        // select 的 option 样式（背景需要跟随主题，仅注入一次）
        if (!document.getElementById('akile-modal-option-style')) {
            const optionStyle = document.createElement('style');
            optionStyle.id = 'akile-modal-option-style';
            optionStyle.textContent = `
                #akile-bg-modal option {
                    background: ${isDark ? '#1f1f1f' : '#ffffff'};
                    color: ${isDark ? '#fff' : '#1a1a1a'};
                }
            `;
            (document.head || document.documentElement).appendChild(optionStyle);
        }

        // 填充选项
        BG_PRESETS.forEach(preset => {
            const opt = document.createElement('option');
            opt.value = preset.value;
            opt.textContent = preset.label;
            select.appendChild(opt);
        });

        // 判断当前值对应哪个预设
        const findMatchingPreset = (val) => {
            if (!val) return '';
            return BG_PRESETS.find(p => p.value !== '__custom__' && p.value === val)
                ? val
                : '__custom__';
        };
        const initialSelectValue = findMatchingPreset(current);
        select.value = initialSelectValue;
        const initialIsCustom = initialSelectValue === '__custom__';

        // 输入框
        const input = document.createElement('input');
        input.type = 'url';
        input.value = current;
        input.placeholder = 'https://example.com/bg.jpg';
        input.style.cssText = `
            width: 100% !important;
            padding: 10px 12px !important;
            font-size: 14px !important;
            border-radius: 10px !important;
            border: 1px solid ${isDark ? 'rgba(255,255,255,0.18)' : 'rgba(128,128,128,0.3)'} !important;
            background: ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.5)'} !important;
            color: ${isDark ? '#fff' : '#1a1a1a'} !important;
            box-sizing: border-box !important;
            outline: none !important;
            transition: border-color 0.15s !important;
            font-family: inherit !important;
        `;

        // 输入框外层容器：通过 max-height / opacity / margin-top 实现展开/收起动画
        // 初始状态直接设置为对应值（首次渲染不会触发 transition）
        const inputWrapper = document.createElement('div');
        inputWrapper.style.cssText = `
            overflow: hidden;
            max-height: ${initialIsCustom ? '80px' : '0'};
            opacity: ${initialIsCustom ? '1' : '0'};
            margin-top: ${initialIsCustom ? '10px' : '0'};
            transition: max-height 0.25s ease, opacity 0.2s ease, margin-top 0.25s ease;
        `;
        inputWrapper.appendChild(input);

        // 根据 select 选项同步 input 状态与 wrapper 显隐
        const syncInputState = () => {
            const v = select.value;
            if (v === '__custom__') {
                // 自定义：显示输入框
                input.disabled = false;
                inputWrapper.style.maxHeight = '80px';
                inputWrapper.style.opacity = '1';
                inputWrapper.style.marginTop = '10px';
                // 若当前 input 值是某个预设值，清空以方便输入新 URL
                const presetVals = BG_PRESETS.filter(p => p.value && p.value !== '__custom__').map(p => p.value);
                if (presetVals.includes(input.value)) {
                    input.value = '';
                }
                setTimeout(() => input.focus(), 0);
            } else {
                // 预设：填入对应 URL 并隐藏输入框
                input.value = v;
                input.disabled = true;
                inputWrapper.style.maxHeight = '0';
                inputWrapper.style.opacity = '0';
                inputWrapper.style.marginTop = '0';
            }
        };
        select.addEventListener('change', syncInputState);
        // 初始化 input 状态（不触发动画，因 wrapper 初始 cssText 已设置好对应状态）
        const v0 = select.value;
        if (v0 === '__custom__') {
            input.disabled = false;
        } else {
            input.value = v0;
            input.disabled = true;
        }

        input.addEventListener('focus', () => {
            input.style.borderColor = '#667eea';
        });
        input.addEventListener('blur', () => {
            input.style.borderColor = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(128,128,128,0.3)';
        });

        // 按钮容器
        const btnRow = document.createElement('div');
        btnRow.style.cssText = `
            display: flex !important;
            justify-content: flex-end !important;
            gap: 8px !important;
            margin-top: 16px !important;
        `;

        // 取消按钮
        const btnCancel = document.createElement('button');
        btnCancel.textContent = '取消';
        btnCancel.style.cssText = `
            padding: 8px 16px !important;
            font-size: 14px !important;
            border-radius: 8px !important;
            border: 1px solid rgba(128,128,128,0.3) !important;
            background: transparent !important;
            color: inherit !important;
            cursor: pointer !important;
            font-family: inherit !important;
            transition: background 0.15s !important;
        `;
        btnCancel.addEventListener('mouseenter', () => {
            btnCancel.style.background = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)';
        });
        btnCancel.addEventListener('mouseleave', () => {
            btnCancel.style.background = 'transparent';
        });

        // 保存按钮
        const btnSave = document.createElement('button');
        btnSave.textContent = '保存';
        btnSave.style.cssText = `
            padding: 8px 18px !important;
            font-size: 14px !important;
            font-weight: 500 !important;
            border-radius: 8px !important;
            border: none !important;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) !important;
            color: #fff !important;
            cursor: pointer !important;
            font-family: inherit !important;
            transition: opacity 0.15s, transform 0.15s !important;
        `;
        btnSave.addEventListener('mouseenter', () => {
            btnSave.style.opacity = '0.9';
        });
        btnSave.addEventListener('mouseleave', () => {
            btnSave.style.opacity = '1';
        });

        btnRow.appendChild(btnCancel);
        btnRow.appendChild(btnSave);

        modal.appendChild(title);
        modal.appendChild(desc);
        modal.appendChild(select);
        modal.appendChild(inputWrapper);
        modal.appendChild(btnRow);
        overlay.appendChild(modal);

        // 动画 keyframes（一次性注入）
        if (!document.getElementById('akile-modal-anim')) {
            const animStyle = document.createElement('style');
            animStyle.id = 'akile-modal-anim';
            animStyle.textContent = `
                @keyframes akileModalIn {
                    from { opacity: 0; transform: scale(0.96) translateY(8px); }
                    to { opacity: 1; transform: scale(1) translateY(0); }
                }
            `;
            (document.head || document.documentElement).appendChild(animStyle);
        }

        // 关闭逻辑
        const closeModal = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') {
                closeModal();
            } else if (e.key === 'Enter' && document.activeElement === input) {
                saveAndClose();
            }
        };
        const saveAndClose = () => {
            const trimmed = input.value.trim();
            if (typeof GM_setValue === 'function') {
                GM_setValue('akile_bg_image', trimmed);
            }
            closeModal();
            // 立即重新注入样式以应用新背景
            injectStyles();
            applyThemeIfChanged();
        };

        btnSave.addEventListener('click', saveAndClose);
        btnCancel.addEventListener('click', closeModal);
        // 点击遮罩空白处关闭
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeModal();
        });
        document.addEventListener('keydown', onKey);

        document.body.appendChild(overlay);
        // 自动聚焦：自定义模式聚焦输入框，预设模式聚焦选择框
        setTimeout(() => {
            if (select.value === '__custom__') {
                input.focus();
                input.select();
            } else {
                select.focus();
            }
        }, 50);
    }

    // 注册油猴菜单命令
    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('Setting', setBackgroundImage);
    }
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
        if (!applied) return; // URL 无效时不注入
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
        const bgPart = getBackgroundImage()
            ? `background: url('${getBackgroundImage()}') center/cover no-repeat fixed;`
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
            footer[class*="layout" i],
            .arco-layout-header,
            [class*="nav-bar" i],
            [class*="navbar" i],
            [class*="topbar" i],
            [class*="top-bar" i],
            [class*="app-header" i] {
                background: var(--akile-nav-bg) !important;
                backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                -webkit-backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                border-bottom: 1px solid var(--akile-glass-border) !important;
            }

            /* 顶部搜索框毛玻璃 */
            [class*="search" i]:not(input) {
                background: var(--akile-glass-bg) !important;
                backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                -webkit-backdrop-filter: blur(var(--akile-glass-blur)) saturate(180%) !important;
                border: 1px solid var(--akile-glass-border) !important;
                border-radius: var(--akile-glass-radius) !important;
                box-shadow: var(--akile-glass-shadow) !important;
            }
            /* 搜索框内部：输入框与子容器透明，避免叠出黑色块 */
            [class*="search" i] > *,
            [class*="search" i] input,
            [class*="search" i] [class*="input" i] {
                background: transparent !important;
                border: none !important;
                box-shadow: none !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }
            /* 搜索框内图标：去掉图标底部的背景块 */
            [class*="search" i] [class*="icon" i],
            [class*="search" i] [class*="ico" i],
            [class*="search" i] [class*="prefix" i],
            [class*="search" i] svg {
                background: transparent !important;
                border: none !important;
                box-shadow: none !important;
                border-radius: 0 !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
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
            [class*="panel-content" i],
            .ak-panel-title,
            .ak-panel-title[data-v-03392556],
            /* 卡片标题行：去除独立框体，避免出现宽度不一的窄框 */
            [class*="panel-title" i],
            [class*="panel-head" i],
            [class*="card-head" i],
            [class*="card-title" i] {
                background: transparent !important;
                border: none !important;
                box-shadow: none !important;
                border-radius: 0 !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }

            /* 外层容器隐形：内部还包含卡片的元素判定为外层大框
               :is() 特异性 (0,2,0) + :has() (0,1,0) = (0,3,0)，压过卡片毛玻璃的 (0,2,0)
               只保留内部四张小卡片各自的毛玻璃 */
            :is(${CARD_SELECTORS}):has(.arco-card),
            :is(${CARD_SELECTORS}):has(.panel-card),
            :is(${CARD_SELECTORS}):has(.status-card),
            :is(${CARD_SELECTORS}):has(.ak-panel-title) {
                background: transparent !important;
                border: none !important;
                box-shadow: none !important;
                border-radius: 0 !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }

            /* 嵌套在卡片内部的元素：去掉背景/边框，避免多层玻璃叠加成黑色块
               只保留最外层卡片的玻璃底；
               但位于网格列 / 弹性项内的卡片属于并列的独立卡片，保留各自玻璃 */
            :is(${CARD_SELECTORS}) :is(${CARD_SELECTORS}):not(.arco-col *):not(.arco-space-item *) {
                background: transparent !important;
                border: none !important;
                box-shadow: none !important;
                border-radius: 0 !important;
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
            }

            /* 统计卡外层列表容器 arco-row.panel-card-list：隐形
               重复写类名抬高特异性，压过上面 [class*="panel" i] 那档 (0,2,0) */
            .panel-card-list.panel-card-list.panel-card-list,
            [class*="card-list" i][class*="card-list" i][class*="card-list" i],
            [class*="card-row" i][class*="card-row" i][class*="card-row" i] {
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
    let applied = false; // 当前是否已应用毛玻璃样式（用于 SPA 路由切换时动态启用/禁用）

    function applyThemeIfChanged() {
        if (!applied) return; // 未应用时不同步主题属性
        const cur = detectTheme();
        if (cur !== lastTheme) {
            lastTheme = cur;
            document.documentElement.setAttribute('data-akile-theme', cur);
        }
    }

    // 应用毛玻璃样式（仅在 URL 有效时）
    function applyGlass() {
        if (applied) return;
        applied = true;
        injectStyles();
        lastTheme = detectTheme();
        document.documentElement.setAttribute('data-akile-theme', lastTheme);
    }

    // 移除毛玻璃样式（URL 切到无效路径时调用）
    function removeGlass() {
        if (!applied) return;
        const style = document.getElementById('akile-glass-style');
        if (style) style.remove();
        document.documentElement.removeAttribute('data-akile-theme');
        applied = false;
        lastTheme = null;
    }

    // 根据 current URL 决定应用或移除
    function handleUrlChange() {
        if (isTargetUrl()) {
            applyGlass();
        } else {
            removeGlass();
        }
    }

    // 监听 SPA 路由变化（pushState / replaceState / popstate / hashchange）
    function setupUrlListeners() {
        const fire = () => setTimeout(handleUrlChange, 0);
        const originalPushState = history.pushState;
        const originalReplaceState = history.replaceState;
        history.pushState = function () {
            originalPushState.apply(this, arguments);
            fire();
        };
        history.replaceState = function () {
            originalReplaceState.apply(this, arguments);
            fire();
        };
        window.addEventListener('popstate', fire);
        window.addEventListener('hashchange', fire);
    }

    function init() {
        // 设置 SPA 路由监听
        setupUrlListeners();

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

        // 初始应用：基于当前 URL 决定是否启用毛玻璃
        handleUrlChange();
    }

    if (document.head) {
        init();
    } else {
        new MutationObserver((_, obs) => {
            if (document.head) { obs.disconnect(); init(); }
        }).observe(document.documentElement, { childList: true });
    }
})();
