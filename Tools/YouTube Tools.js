// ==UserScript==
// @name         YouTube Tools
// @namespace    https://greasyfork.org/zh-CN/scripts/544945-youtube-自动选择最高画质-自动跳过广告
// @version      5.1.2
// @description  自动将 YouTube 视频设置为最高可用画质，将详细统计信息中的 Connection Speed (Kbps) 换算为 MB/s，并自动检测 YouTube 所在地区、IP 及视频 CDN 节点。稳定、高效、省心。
// @author       StarNol
// @match        *://*.youtube.com/*
// @exclude      *://*.youtube.com/shorts/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=youtube.com
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @connect      redirector.googlevideo.com
// @run-at       document-end
// @license      MIT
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

    // ========== 配置系统（GM 持久化） ==========
    const DEFAULT_CONFIG = {
        setQuality: true,   // 自动最高画质开关
        convertSpeed: true,
        detectRegion: true,
        showPopup: true,
        debug: false
    };

    let CONFIG = loadConfig();

    function loadConfig() {
        const stored = GM_getValue('yt_tools_config', null);
        if (stored) {
            try {
                return Object.assign({}, DEFAULT_CONFIG, JSON.parse(stored));
            } catch (e) {}
        }
        return Object.assign({}, DEFAULT_CONFIG);
    }

    function saveConfig() {
        GM_setValue('yt_tools_config', JSON.stringify(CONFIG));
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
                    开启后自动按 原画 → 4K → 2K → 1080P Premium → 1080P → 720P → …<br>从高到低依次尝试，调整到当前视频可用的最高画质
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
                    <span>右下角弹窗提示</span>
                </label>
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

        overlay.appendChild(dialog);
        document.documentElement.appendChild(overlay);

        // --- 按钮事件 ---
        dialog.querySelector('#cfg-cancel').addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

        dialog.querySelector('#cfg-save').addEventListener('click', () => {
            CONFIG.setQuality = dialog.querySelector('#cfg-setQuality').checked;
            CONFIG.convertSpeed = dialog.querySelector('#cfg-convertSpeed').checked;
            CONFIG.detectRegion = dialog.querySelector('#cfg-detectRegion').checked;
            CONFIG.showPopup = dialog.querySelector('#cfg-showPopup').checked;
            CONFIG.debug = dialog.querySelector('#cfg-debug').checked;
            saveConfig();
            overlay.remove();
            logInfo('设置已保存，部分功能需刷新页面生效。');
        });
    }

    // 注册油猴菜单
    GM_registerMenuCommand('Tools 设置', openSettingsPopup);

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
     * 从高到低依次尝试，确定当前视频可用的最高画质目标
     * 固定顺序: 原画 → 4K → 2K → 1080P Premium → 1080P → 720P → 480P → 360P → 240P → 144P
     * @returns {{id: string, label: string, formatId?: number} | null} 目标画质，null 表示均不可用
     */
    function pickBestQuality(player, availableQualities) {
        const premium = findPremium1080(player);
        for (const q of QUALITY_ORDER) {
            if (q.id === 'premium1080') {
                // Premium 优先于普通 1080P：仅在检测到增强码率格式时命中
                if (premium) return { id: 'hd1080', label: q.label, formatId: premium.formatId };
            } else if (availableQualities.includes(q.id)) {
                return { id: q.id, label: q.label };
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

        player.setPlaybackQualityRange(target.id);
        player.setPlaybackQuality(target.id);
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

    let cachedIp = null;
    let lastDetectedIp = null; // 上次检测时的 IP，用于判断 IP 是否发生变动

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

    // 3.3 IP 获取（force = true 时绕过缓存重新请求）
    async function fetchIpAddress(force = false) {
        if (cachedIp && !force) return cachedIp;
        try {
            const response = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
            const data = await response.json();
            cachedIp = data.ip;
            return cachedIp;
        } catch (error) {
            log('IP 获取失败:', error);
            return cachedIp || '获取失败';
        }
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

    // 3.5 控制台输出（使用统一规范）
    async function logRegionInfo(regionCode, regionName, cdnInfo, ip) {
        if (!ip) ip = await fetchIpAddress();
        logInfo('📊 YouTube 检测信息汇总');
        logSuccess('🌍 分配地区', `${regionName} (${regionCode})`);
        logSuccess('📡 当前 IP', ip);
        logSuccess('⚡ CDN 节点', cdnInfo);
    }

    // 3.6 弹窗显示逻辑（通用右下角 Toast，地区弹窗与画质弹窗共用）
    /**
     * 通用右下角弹窗（滑入 → 停留 → 滑出）
     * @param {string} id - 弹窗元素 ID（同 ID 旧弹窗会被替换）
     * @param {string} html - 弹窗内容 HTML
     * @param {number} [duration=6000] - 停留时长（ms）
     */
    function showToast(id, html, duration = 6000) {
        const oldToast = document.getElementById(id);
        if (oldToast) oldToast.remove();

        const toast = document.createElement('div');
        toast.id = id;
        toast.innerHTML = html;
        toast.style.cssText = `
            position: fixed !important; background-color: rgba(28, 28, 30, 0.95) !important;
            color: #ffffff !important; padding: 15px 25px !important; border-radius: 8px !important;
            font-size: 14px !important; z-index: 2147483647 !important;
            box-shadow: 0 8px 24px rgba(0,0,0,0.6) !important; border-left: 4px solid #ff0000 !important;
            pointer-events: none !important; transition: left 0.5s cubic-bezier(0.25, 0.8, 0.25, 1) !important;
            margin: 0 !important; font-family: sans-serif !important; line-height: 1.5 !important;
        `;

        document.documentElement.appendChild(toast);

        const rect = toast.getBoundingClientRect();
        const toastWidth = rect.width || 320;
        const toastHeight = rect.height || 70;
        const offsetRight = 30;
        const offsetBottom = 40;

        toast.style.top = `${window.innerHeight - toastHeight - offsetBottom}px`;
        toast.style.left = `${window.innerWidth}px`;

        setTimeout(() => {
            const targetLeft = window.innerWidth - toastWidth - offsetRight;
            toast.style.left = `${targetLeft}px`;
        }, 100);

        const onResize = () => {
            if (document.getElementById(id)) {
                const currentRect = toast.getBoundingClientRect();
                toast.style.top = `${window.innerHeight - currentRect.height - offsetBottom}px`;
                toast.style.left = `${window.innerWidth - currentRect.width - offsetRight}px`;
            }
        };
        window.addEventListener('resize', onResize);

        setTimeout(() => {
            toast.style.left = `${window.innerWidth + 50}px`;
            setTimeout(() => {
                window.removeEventListener('resize', onResize);
                toast.remove();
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
    async function detectRegion(forceIpRefresh) {
        const currentIp = await fetchIpAddress(forceIpRefresh);
        const ipChanged = lastDetectedIp !== null && currentIp !== lastDetectedIp;
        const previousIp = lastDetectedIp;
        lastDetectedIp = currentIp;

        if (ipChanged) {
            log(`地区检测: 检测到 IP 变动 (${previousIp} → ${currentIp})，同步地区快照已过期，重新通过网络获取...`);
        }

        let regionCode;
        if (ipChanged) {
            // IP 已变动：同步快照不可信，优先实时网络获取
            regionCode = await fallbackFetchRegion();
            if (!regionCode) {
                log('地区检测: 网络获取失败，退回同步快照（可能为旧值）。');
                regionCode = getSyncRegion();
            }
        } else {
            // IP 未变动：同步快照仍然有效，直接使用（零额外请求）
            regionCode = getSyncRegion() || await fallbackFetchRegion();
        }

        if (!regionCode) {
            log('地区检测: 未能确定地区。');
            return;
        }

        await checkAndNotify(regionCode, currentIp, ipChanged);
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

    // ========== 脚本主入口 ==========
    logInfo('脚本启动成功！', `v5.7`);

    // --- 启动画质选择功能 ---
    if (CONFIG.setQuality) {
        logInfo('自动最高画质已启用，尝试顺序:', QUALITY_ORDER.map(q => q.label).join(' → '));
        // 常驻看门狗：每 2 秒检查一次，直到当前视频画质确认生效为止（解决刷新页面不触发问题）
        setInterval(ensureQualityWatchdogTick, 2000);
        ensureQualityWatchdogTick(); // 首次加载立即执行
        window.addEventListener('yt-navigate-finish', () => {
            log('--- 页面导航完成，立即检查画质 ---');
            ensureQualityWatchdogTick();
        });
    }

    // --- 启动统计信息网速换算功能 ---
    initStatsObserver();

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
