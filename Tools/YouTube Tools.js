// ==UserScript==
// @name         YouTube Tools
// @namespace    https://greasyfork.org/zh-CN/scripts/544945-youtube-自动选择最高画质-自动跳过广告
// @version      5.0
// @description  自动将 YouTube 视频设置为最高可用画质，将详细统计信息中的 Connection Speed (Kbps) 换算为 MB/s，并自动检测 YouTube 所在地区、IP 及视频 CDN 节点。稳定、高效、省心。
// @author       StarNol
// @match        *://*.youtube.com/*
// @exclude      *://*.youtube.com/shorts/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=youtube.com
// @grant        GM_xmlhttpRequest
// @connect      redirector.googlevideo.com
// @run-at       document-end
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // ========== 全局配置区 ==========
    const CONFIG = {
        // --- 画质相关配置 ---
        setQuality: true,          // 是否启用自动画质选择功能
        preferredQualities: ['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720'], // 优先画质列表

        // --- 统计信息网速换算配置 ---
        convertSpeed: true,       // 是否将 Connection Speed (Kbps) 换算为 MB/s

        // --- 地区 / IP / CDN 检测配置 ---
        detectRegion: true,        // 是否启用地区 IP CDN 检测
        showPopup: true,           // 是否显示右下角弹窗提示（每天同地区仅弹一次）

        // --- 调试模式 ---
        debug: false               // 设置为 true 可在控制台看到详细日志
    };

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
            'color: #4CAF50; font-weight: bold; font-size: 13px;',
            ''
        );
    };

    // ========== 模块一：画质选择 ==========

    /**
     * 设置画质的核心函数
     * @param {object} player - YouTube 播放器实例
     * @returns {boolean} - 是否成功设置或检查完毕
     */
    function setBestQuality(player) {
        if (!player || typeof player.getAvailableQualityLevels !== 'function') {
            log('画质模块: 播放器或 API 不可用。');
            return false;
        }

        const availableQualities = player.getAvailableQualityLevels();
        if (availableQualities.length === 0) {
            log('画质模块: 画质列表为空，等待下一次机会。');
            return false;
        }

        log('画质模块: 可用画质:', availableQualities);

        for (const quality of CONFIG.preferredQualities) {
            if (availableQualities.includes(quality)) {
                const currentQuality = player.getPlaybackQuality();
                if (currentQuality !== quality) {
                    player.setPlaybackQualityRange(quality);
                    player.setPlaybackQuality(quality);
                    logInfo(`✅ 画质已成功切换到 -> ${quality}`);
                } else {
                    log(`👍 当前画质 (${currentQuality}) 已是最佳，无需更改。`);
                }
                return true;
            }
        }

        log('🤷‍♂️ 未找到偏好的画质选项。');
        return true;
    }

    /**
     * 轮询检查播放器是否准备就绪并设置画质
     */
    function pollingCheckQuality() {
        let attempts = 0;
        const maxAttempts = 15;

        const intervalId = setInterval(() => {
            const player = document.getElementById('movie_player');
            attempts++;

            if (player && typeof player.getAvailableQualityLevels === 'function') {
                if (setBestQuality(player)) {
                    clearInterval(intervalId);
                    attachStateChangeListener(player);
                }
            }

            if (attempts >= maxAttempts) {
                log('画质模块: 超时，未能找到播放器或设置画质。');
                clearInterval(intervalId);
            }
        }, 1000);
    }

    /**
     * 附加 onStateChange 监听器，用于在视频变化后快速恢复画质
     */
    function attachStateChangeListener(player) {
        if (player.dataset.qualityListenerAttached === 'true') return;
        player.addEventListener('onStateChange', (state) => {
            if (state === 1) { // 1 = 正在播放
                log('▶️ 播放状态改变，重新检查画质...');
                setTimeout(() => setBestQuality(player), 250);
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

    // 3.1 常规地区获取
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

    // 3.2 备用地区获取 (/premium 页面测试)
    async function fallbackFetchRegion() {
        try {
            const response = await fetch('/premium', { headers: { 'accept-language': 'en-US,en;q=0.9' } });
            const text = await response.text();
            if (text.includes('www.google.cn')) return 'CN';
            const match = text.match(/"INNERTUBE_CONTEXT_GL"\s*:\s*"([^"]+)"/);
            if (match && match[1]) return match[1];
        } catch (error) {
            log('地区检测 fallback 出错:', error);
        }
        return null;
    }

    // 3.3 IP 获取
    async function fetchIpAddress() {
        if (cachedIp) return cachedIp;
        try {
            const response = await fetch('https://api.ipify.org?format=json');
            const data = await response.json();
            cachedIp = data.ip;
            return cachedIp;
        } catch (error) {
            log('IP 获取失败:', error);
            return '获取失败';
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
    async function logRegionInfo(regionCode, regionName, cdnInfo) {
        const ip = await fetchIpAddress();
        logInfo('📊 YouTube 检测信息汇总');
        logSuccess('🌍 分配地区', `${regionName} (${regionCode})`);
        logSuccess('📡 当前 IP', ip);
        logSuccess('⚡ CDN 节点', cdnInfo);
    }

    // 3.6 弹窗显示逻辑
    function showNotification(regionCode, regionName, cdnInfo) {
        const oldToast = document.getElementById('yt-region-notifier-starnol');
        if (oldToast) oldToast.remove();

        const toast = document.createElement('div');
        toast.id = 'yt-region-notifier-starnol';
        toast.innerHTML = `
            <div style="margin-bottom: 5px;">您当前访问的是来自 <b style="color:#ff4a4a; font-weight:bold;">${regionName}</b> 的 YouTube，欢迎使用~</div>
            <div style="font-size: 12px; color: #a1a1aa; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 5px;">节点流向: ${cdnInfo}</div>
        `;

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
            if (document.getElementById('yt-region-notifier-starnol')) {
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
        }, 6000);
    }

    // 3.7 核心判定与触发
    async function checkAndNotify(regionCode) {
        if (location.pathname.startsWith('/shorts/')) return;
        if (!regionCode) return;

        const regionName = countryMap[regionCode] || regionCode;
        const cdnInfo = await getYouTubeCDN();

        logRegionInfo(regionCode, regionName, cdnInfo);

        if (!CONFIG.showPopup) return;

        const today = new Date().toLocaleDateString();
        const lastDate = localStorage.getItem('yt_region_lastDate');
        const lastRegion = localStorage.getItem('yt_region_lastRegion');

        // CN (中国大陆) 归属地每次刷新都强制弹窗，以示警告；
        // 其他地区保持原有逻辑：每天同地区仅弹一次
        const forcePopup = (regionCode === 'CN');
        if (forcePopup || today !== lastDate || regionCode !== lastRegion) {
            showNotification(regionCode, regionName, cdnInfo);
            // CN 地区不写入记忆，确保每次刷新都会再次弹窗
            if (!forcePopup) {
                localStorage.setItem('yt_region_lastDate', today);
                localStorage.setItem('yt_region_lastRegion', regionCode);
            }
        }
    }

    // 3.8 轮询与备用方案结合
    function waitForRegion() {
        let attempts = 0;
        const timer = setInterval(async () => {
            const syncRegion = getSyncRegion();
            if (syncRegion) {
                clearInterval(timer);
                checkAndNotify(syncRegion);
                return;
            }
            attempts++;
            if (attempts > 10) {
                clearInterval(timer);
                const fallbackRegion = await fallbackFetchRegion();
                if (fallbackRegion) checkAndNotify(fallbackRegion);
            }
        }, 200);
    }

    // ========== 脚本主入口 ==========
    logInfo('脚本启动成功！', `v5.0`);

    // --- 启动画质选择功能 ---
    if (CONFIG.setQuality) {
        logInfo('画质选择功能已启用，优先级:', CONFIG.preferredQualities.join(' → '));
        window.addEventListener('yt-navigate-finish', () => {
            log('--- 页面导航完成，启动画质检查 ---');
            pollingCheckQuality();
        });
        pollingCheckQuality(); // 首次加载时执行
    }

    // --- 启动统计信息网速换算功能 ---
    initStatsObserver();

    // --- 启动地区 / IP / CDN 检测功能 ---
    if (CONFIG.detectRegion) {
        logInfo('地区/IP/CDN 检测功能已启用。');
        window.addEventListener('yt-navigate-finish', () => {
            waitForRegion();
        });
        waitForRegion(); // 首次加载时执行
    }

})();
