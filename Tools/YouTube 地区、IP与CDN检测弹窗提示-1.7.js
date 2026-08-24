// ==UserScript==
// @name         YouTube 地区、IP与CDN检测弹窗提示
// @namespace    http://tampermonkey.net/
// @version      1.7
// @description  自动检测YouTube所在地区、IP及视频CDN节点。通过右下角弹窗和控制台输出信息。排除Shorts页面。
// @author       StarNol
// @match        *://*.youtube.com/*
// @exclude      *://*.youtube.com/shorts/*
// @grant        GM_xmlhttpRequest
// @connect      redirector.googlevideo.com
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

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

    // 1. 常规地区获取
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

    // 2. 备用地区获取 (/premium 页面测试)
    async function fallbackFetchRegion() {
        try {
            const response = await fetch('/premium', { headers: { 'accept-language': 'en-US,en;q=0.9' } });
            const text = await response.text();
            if (text.includes('www.google.cn')) return 'CN';
            const match = text.match(/"INNERTUBE_CONTEXT_GL"\s*:\s*"([^"]+)"/);
            if (match && match[1]) return match[1];
        } catch (error) {}
        return null;
    }

    // 3. IP 获取
    async function fetchIpAddress() {
        if (cachedIp) return cachedIp;
        try {
            const response = await fetch('https://api.ipify.org?format=json');
            const data = await response.json();
            cachedIp = data.ip;
            return cachedIp;
        } catch (error) {
            return '获取失败';
        }
    }

    // 4. 获取 YouTube CDN 节点 (含扩充版 IATA 字典)
    function getYouTubeCDN() {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: "GET",
                url: "https://redirector.googlevideo.com/report_mapping",
                onload: function(response) {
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
                onerror: function() {
                    resolve("请求被拦截或出错");
                }
            });
        });
    }

    // 5. 控制台输出
    async function logToConsole(regionCode, regionName, cdnInfo) {
        const ip = await fetchIpAddress();
        console.log(
            `%c YouTube 地区与IP检测 (By StarNol) %c\n` +
            `🌍 分配地区: %c${regionName} (${regionCode})%c\n` +
            `📡 当前 IP : %c${ip}%c\n` +
            `⚡ CDN 节点: %c${cdnInfo}%c`,
            'color: white; background: #ff0000; padding: 4px 8px; border-radius: 4px; font-weight: bold;', '',
            'color: #4CAF50; font-weight: bold; font-size: 14px;', '',
            'color: #2196F3; font-weight: bold; font-size: 14px;', '',
            'color: #FF9800; font-weight: bold; font-size: 14px;', ''
        );
    }

    // 6. 弹窗显示逻辑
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

    // 7. 核心判定与触发
    async function checkAndNotify(regionCode) {
        if (location.pathname.startsWith('/shorts/')) return;
        if (!regionCode) return;

        const regionName = countryMap[regionCode] || regionCode;
        const cdnInfo = await getYouTubeCDN();

        logToConsole(regionCode, regionName, cdnInfo);

        const today = new Date().toLocaleDateString();
        const lastDate = localStorage.getItem('yt_region_lastDate');
        const lastRegion = localStorage.getItem('yt_region_lastRegion');

        // 上线或日常使用时保留此 if 判断
        if (today !== lastDate || regionCode !== lastRegion) {
            showNotification(regionCode, regionName, cdnInfo);
            localStorage.setItem('yt_region_lastDate', today);
            localStorage.setItem('yt_region_lastRegion', regionCode);
        }
    }

    // 8. 轮询与备用方案结合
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

    // 初始化
    waitForRegion();

    // 监听单页跳转
    window.addEventListener('yt-navigate-finish', () => {
        waitForRegion();
    });

})();