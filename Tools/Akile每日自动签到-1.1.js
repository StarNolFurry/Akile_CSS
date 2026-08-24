// ==UserScript==
// @name         Akile.ai 每日自动签到
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  访问 akile.ai/console 时自动获取 Token 并提交每日签到
// @author       StarNol
// @match        *://akile.ai/console*
// @match        *://*.akile.ai/console*
// @grant        GM_xmlhttpRequest
// @grant        GM_notification
// @connect      api.akile.ai
// ==/UserScript==

(function() {
    'use strict';

    // 智能获取本地 Token 的函数
    function getAuthToken() {
        // 1. 遍历 localStorage，寻找以 'eyJ' (JWT 的典型开头) 字符串
        for (let i = 0; i < localStorage.length; i++) {
            let key = localStorage.key(i);
            let value = localStorage.getItem(key);

            // 如果直接是 JWT 字符串
            if (typeof value === 'string' && value.startsWith('eyJ')) {
                return value;
            }

            // 如果 Token 被包装在 JSON 对象中 (例如 {"token": "eyJ..."})
            try {
                let parsed = JSON.parse(value);
                if (parsed && typeof parsed === 'object') {
                    for (let k in parsed) {
                        if (typeof parsed[k] === 'string' && parsed[k].startsWith('eyJ')) {
                            return parsed[k];
                        }
                    }
                }
            } catch (e) {
                // 解析失败说明不是 JSON，忽略继续
            }
        }

        // 2. 如果 localStorage 里没有，尝试在 Cookie 中寻找
        const cookies = document.cookie.split(';');
        for (let cookie of cookies) {
            const parts = cookie.trim().split('=');
            if (parts.length === 2 && parts[1].startsWith('eyJ')) {
                return parts[1];
            }
        }

        return null; // 没找到 Token
    }

    // 获取今天的日期字符串，用于判断今天是否已签到
    const today = new Date().toDateString();
    const lastCheckin = localStorage.getItem('akile_last_checkin_date');

    if (lastCheckin === today) {
        console.log("🟢 [Akile自动签到] 今日已完成签到，跳过请求。");
        return;
    }

    // 延迟 3 秒执行，确保页面数据加载完毕并且 Token 已经写入
    setTimeout(() => {
        console.log("🟡 [Akile自动签到] 正在尝试获取 Authorization Token...");

        const liveToken = getAuthToken();

        if (!liveToken) {
            console.error("🔴 [Akile自动签到] 无法在浏览器中找到 Token，请确认你是否已登录。");
            GM_notification({
                title: "Akile 签到失败",
                text: "未找到登录凭证，请重新登录。",
                timeout: 3000
            });
            return;
        }

        console.log("🟡 [Akile自动签到] 成功获取 Token，准备发送签到请求...");

        GM_xmlhttpRequest({
            method: "GET",
            url: "https://api.akile.ai/api/v1/user/Checkin",
            headers: {
                "accept": "application/json, text/plain, */*",
                "accept-language": "zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6,ja;q=0.5",
                "authorization": liveToken, // <--- 这里使用了实时读取的 Token
                "origin": "https://akile.ai",
                "referer": "https://akile.ai/",
                "user-agent": navigator.userAgent
            },
            onload: function(response) {
                try {
                    const res = JSON.parse(response.responseText);
                    console.log("🟢 [Akile自动签到] 成功获取响应:", res);

                    GM_notification({
                        title: "Akile 自动签到",
                        text: "签到请求已发送，具体状态请按 F12 查看控制台日志。",
                        timeout: 3000
                    });

                    // 请求发送成功后，记录今天的日期，防止重复提交
                    localStorage.setItem('akile_last_checkin_date', today);
                } catch (e) {
                    console.error("🔴 [Akile自动签到] 解析响应失败:", e);
                }
            },
            onerror: function(error) {
                console.error("🔴 [Akile自动签到] 请求出错:", error);
            }
        });
    }, 3000); // 3000ms 延迟
})();