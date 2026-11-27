// ==UserScript==
// @name                 GitHub Releases 浏览优化
// @name:en              GitHub Releases Navigation Enhancer
// @namespace            https://github.com/wha4up
// @icon                 https://raw.githubusercontent.com/wha4up/GitHub-Releases-Navigation-Enhancer/refs/heads/main/GithubFiler.webp
// @version              2.9.10
// @description          解决发布说明过长挤占发布列表空间、发布文件过多难定位目标文件的问题，通过优化说明界面和增加筛选功能，实现需求文件的快速定位，提升浏览体验。
// @description:en       Tackles the issues of lengthy release notes taking up too much space and the difficulty of locating specific files among numerous assets. By optimizing the notes interface and adding powerful filtering features, it enables quick location of desired files and enhances the Browse experience.
// @author               eecopilot,wha4up(with assistance from Gemini/Deepseek/ChatGPT)
// @match                https://github.com/*
// @exclude              https://github.com/*/*/releases/new*
// @exclude              https://github.com/*/*/releases/edit/*
// @noframes
// @grant                GM_setValue
// @grant                GM_getValue
// @grant                GM_deleteValue
// @grant                GM_registerMenuCommand
// @homepage             https://github.com/wha4up/GitHub-Releases-Navigation-Enhancer
// @supportURL           https://github.com/wha4up/GitHub-Releases-Navigation-Enhancer/issues
// @downloadURL          https://raw.githubusercontent.com/wha4up/GitHub-Releases-Navigation-Enhancer/main/GitHub-Releases-Navigation-Enhancer.user.js
// @updateURL            https://raw.githubusercontent.com/wha4up/GitHub-Releases-Navigation-Enhancer/main/GitHub-Releases-Navigation-Enhancer.user.js
// @license              MIT
// ==/UserScript==

/*
 * This script is a modified version of 'github-release-platform-filter' (version 0.3.3)
 * Originally created by eecopilot.
 * Original project: https://github.com/eecopilot/github-release-platform-filter
 *
 * Modifications and additions by wha4up and Gemini.
 * Copyright (c) 2025 wha4up.
 *
 * This entire work (including original and modifications) is licensed under the MIT License.
 *
 * MIT License
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

(function () {
    'use strict';

    const ReleaseNotesCollapser = class {
        constructor() {
            this.EXCLUDE_SELECTORS = [
                '.AppHeader',
                `.${GithubReleaseEnhancer.config.CLASS_NAMES.SETTINGS_OVERLAY}`,
            ].join(',');

            this.activePanels = new Set();
            this.boundClickHandler = null;
            this.lastTapTime = 0;
            this.timerId = null;
            this.autoCollapsing = false;
        }

        initForPanel(panel) {
            if (!GithubReleaseEnhancer.store.state.clickOutsideToCollapse) return;
            this.activePanels.add(panel);
            if (this.boundClickHandler) return;

            this.boundClickHandler = this.handleDocumentClick.bind(this);
            if (this.timerId) {
                clearTimeout(this.timerId);
            }
            this.timerId = setTimeout(() => {
                document.addEventListener('click', this.boundClickHandler, { capture: true });
                document.addEventListener('touchend', this.boundClickHandler, { capture: true });
                this.timerId = null;
            }, 50);
        }

        handleDocumentClick(event) {
            if (this.activePanels.size === 0) return;

            if (event.type === 'touchend') {
                const now = Date.now();
                if (now - this.lastTapTime < 300) return;
                this.lastTapTime = now;
            }

            const target = event.target;
            for (const panel of this.activePanels) {
                if (panel.contains(target)) return;
            }
            if (target.closest?.(this.EXCLUDE_SELECTORS)) return;

            this.collapsePanels();
        }

        collapsePanels() {
            const panels = Array.from(this.activePanels);
            this.activePanels.clear();
            this.autoCollapsing = true;
            try {
                panels.forEach(panel => {
                    if (!GithubReleaseEnhancer.core.releaseNotes.isPanelExpanded(panel)) {
                        return;
                    }
                    const toggleBtn = panel.querySelector(`.${GithubReleaseEnhancer.config.CLASS_NAMES.TOGGLE_BUTTON}[data-ghre-toggle="notes"]`);
                    if (toggleBtn) {
                        toggleBtn.click();
                    } else {
                        GithubReleaseEnhancer.core.releaseNotes.applyPanelExpanded(panel, false);
                    }
                });
            } finally {
                this.autoCollapsing = false;
            }
            this.cleanup();
        }

        releasePanel(panel) {
            this.activePanels.delete(panel);
            if (this.activePanels.size === 0) this.cleanup();
        }

        cleanup() {
            if (this.timerId) {
                clearTimeout(this.timerId);
                this.timerId = null;
            }
            if (this.boundClickHandler) {
                document.removeEventListener('click', this.boundClickHandler, { capture: true });
                document.removeEventListener('touchend', this.boundClickHandler, { capture: true });
                this.boundClickHandler = null;
            }
            this.activePanels.clear();
        }
    };

    const setsEqual = (a, b) => {
        if (a === b) return true;
        if (!(a instanceof Set) || !(b instanceof Set)) return false;
        if (a.size !== b.size) return false;
        for (const value of a) {
            if (!b.has(value)) return false;
        }
        return true;
    };

    const findSupplementaryFilter = (type) => GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.find(f => f.id === type);

    const NEVER_MATCHES = /(?!)/;

    const shallowEqual = (objA, objB) => {
        if (Object.is(objA, objB)) return true;
        if (typeof objA !== 'object' || objA === null || typeof objB !== 'object' || objB === null) {
            return false;
        }
        const keysA = Object.keys(objA);
        const keysB = Object.keys(objB);
        if (keysA.length !== keysB.length) return false;
        for (let i = 0; i < keysA.length; i++) {
            const key = keysA[i];
            if (!Object.prototype.hasOwnProperty.call(objB, key)) {
                return false;
            }
            const valA = objA[key];
            const valB = objB[key];
            if (valA instanceof Set && valB instanceof Set) {
                if (!setsEqual(valA, valB)) return false;
                continue;
            }
            if (!Object.is(valA, valB)) return false;
        }
        return true;
    };

    const createStore = (initialState) => {
        let state = { ...initialState };
        const listeners = new Set();
        let isNotifying = false;
        let hasPendingUpdate = false;

        const notify = () => {
            if (isNotifying) {
                hasPendingUpdate = true;
                return;
            }
            isNotifying = true;
            listeners.forEach(listener => {
                try { listener(state); } catch (e) { console.error('[GRNE] store listener error:', e); }
            });
            isNotifying = false;
            if (hasPendingUpdate) {
                hasPendingUpdate = false;
                queueMicrotask(notify);
            }
        };

        const setState = (update) => {
            const nextState = { ...state, ...update };
            if (shallowEqual(state, nextState)) {
                return;
            }
            state = nextState;
            notify();
        };

        const subscribe = (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        };

        return {
            get state() { return state; },
            setState,
            subscribe
        };
    };

    const createLifecycleScope = () => {
        const disposers = [];
        return {
            add(fn) {
                if (typeof fn === 'function') disposers.push(fn);
                return fn;
            },
            dispose() {
                while (disposers.length) {
                    const fn = disposers.pop();
                    try { fn(); } catch (e) { console.error('[GRNE] lifecycle cleanup error:', e); }
                }
            }
        };
    };

    const GithubReleaseEnhancer = {
        store: null,
        _globalClickHandler: null,
        _globalKeydownHandler: null,
        _unsubscribe: null,
        _isInitialized: false,
        assetCache: new Map(),
        notesCollapser: null,
        _downloadClickHandler: null,
        _resizeHandler: null,
        _notesResizeObserver: null,
        _notesResizeTimer: null,
        _scope: null,

        config: {
            RELEASE_NOTES_MAX_HEIGHT_DEFAULT: 300,
            DEBOUNCE_DELAY: 200,
            ARCH_CHECK_ORDER: ['arm64', 'x64', 'x86', 'arm', 'oth'],
            STORAGE_KEY_SETTINGS: 'ghre_user_settings_v3.8',
            STORAGE_KEY_DOWNLOADS: 'ghre_download_history_v1',
            MAX_DOWNLOADS_PER_REPO: 10,
            MAX_DOWNLOADS_TOTAL: 500,
            HISTORY_PANEL_MAX_ROWS: 5,
            DOWNLOAD_PROMPT_TIMEOUT: 15000,
            BEST_MATCH_SCORES: {
                PLATFORM_MATCH: 40, PLATFORM_AGNOSTIC: 12,
                ARCH_MATCH: 35, ARCH_UNKNOWN: 8,
                LANGUAGE_MATCH: 15, LANGUAGE_UNKNOWN: 4,
                RESOLUTION_MATCH: 10, RESOLUTION_UNKNOWN: 3,
                KEYWORD_PENALTY: -20,
            },
            DEFAULT_AGNOSTIC_PLATFORM_MODE: 'auto',
            createDefaultSettings() {
                const C = GithubReleaseEnhancer.config;
                return {
                    releaseNotesMaxHeight: C.RELEASE_NOTES_MAX_HEIGHT_DEFAULT,
                    hiddenKeywords: [...C.HIDDEN_KEYWORDS_DEFAULT],
                    clickOutsideToCollapse: true,
                    filterMode: 'smart',
                    enableBestMatch: true,
                    enableDownloadHistory: true,
                    autoHistoryOnly: false,
                    enableDownloadPrompt: true,
                    downloadVersionAction: 'ask',
                    preferredFilters: {},
                    agnosticPlatformMode: C.DEFAULT_AGNOSTIC_PLATFORM_MODE,
                };
            },
            createDefaultFilterState() {
                return {
                    selectedPlatforms: new Set(),
                    selectedArchs: new Set(),
                    filterMatchLanguage: false,
                    filterMatchResolution: false,
                    hideByKeyword: true,
                    hideSourceCode: false,
                };
            },
            texts: {
                filterButton: { zh: '筛选', en: 'Filter' }, expandButton: { zh: '展开 ▾', en: 'Expand ▾' },
                collapseButton: { zh: '收起 ▴', en: 'Collapse ▴' }, settingsPanelTitle: { zh: '脚本设置 - GitHub Releases 优化', en: 'Settings - GitHub Releases Enhancer' },
                settingsSaveButton: { zh: '保存设置', en: 'Save Settings' }, settingsSaveFailed: { zh: '保存失败，请重试', en: 'Save failed, please retry' },
                settingsBestMatchLabel: { zh: '启用“优胜劣汰” (有完美匹配时隐藏通用/兼容包)', en: 'Enable "Best Match" (Hide generic/compatible assets if perfect match exists)' },
                settingsMaxHeightLabel: { zh: '发布说明默认最大高度 (px):', en: 'Release Notes Default Max Height (px):' },
                settingsHiddenRuleLabel: { zh: "自定义隐藏关键字 (.开头为后缀, 否则为关键词, 含空格或逗号的需加''):", en: "Custom Hidden Keywords (. for suffix, keyword otherwise, quote rules containing spaces or commas):" },
                settingsHiddenRulePlaceholder: { zh: "例如: suffix:.sig, word:debug, regex:^sha256, 'source code'", en: "e.g.: suffix:.sig, word:debug, regex:^sha256, 'source code'" },
                settingsClickOutsideLabel: { zh: '点击页面空白处收起发布说明', en: 'Click outside to collapse release notes' },
                platformFilterTitle: { zh: "平台筛选", en: "Platform Filters" },
                supplementaryFilterTitle: { zh: "补充筛选", en: "Supplementary Filters" }, selectAllLabel: { zh: '全选', en: 'Select All' },
                deselectAllLabel: { zh: '清空', en: 'Clear' }, restoreLabel: { zh: '恢复', en: 'Restore' },
                hiddenAssetCountTitle: { zh: "隐藏的资产数量", en: "Number of hidden assets" },
                activeFilterCountTitle: { zh: '已激活筛选规则数量', en: 'Number of active filters' },
                keywordLabel: { zh: '关键字', en: 'Keywords' },
                langLabel: { zh: '语言', en: 'Language' }, resLabel: { zh: '分辨率', en: 'Resolution' },
                sourceCodeLabel: { zh: '源码', en: 'Source Code' },
                settingsMenuName: { zh: 'GitHub Releases 优化设置', en: 'GitHub Releases Enhancer Settings' },
                filterModeLabel: { zh: '默认筛选模式', en: 'Default Filter Mode' },
                intelligentFilterLabel: { zh: '智能筛选', en: 'Intelligent Filter' },
                preferredFilterLabel: { zh: '偏好筛选', en: 'Preferred Filter' },
                historyOnlyChipTitle: { zh: '点击只看下载历史中匹配的资源，其他文件折叠', en: 'Click to show only assets matching your download history; hide the rest' },
                historyOnlyActiveChipTitle: { zh: '正在只看历史资源；点击恢复显示全部文件', en: 'Showing only history matches; click to show all files' },
                historyPanelTitle: { zh: '历史记录', en: 'Download history' },
                historyPanelIconTitle: { zh: '查看下载历史', en: 'View download history' },
                historyEmptyLabel: { zh: '暂无下载历史', en: 'No download history yet' },
                historyCurrentBadge: { zh: '当前使用', en: 'In use' },
                historyExportLabel: { zh: '导出', en: 'Export' },
                historyImportLabel: { zh: '导入', en: 'Import' },
                settingsHistoryLabel: { zh: '下载历史', en: 'Download history' },
                historyUsageLabel: { zh: '已记录 {used} / {max} 条', en: 'Recorded {used} / {max}' },
                historyImportDone: { zh: '导入完成:{repos} 个仓库,新增 {added} 条,更新 {updated} 条', en: 'Imported {repos} repos, {added} new, {updated} updated' },
                historyImportFailed: { zh: '导入失败:文件不是有效的下载历史', en: 'Import failed: not a valid download history file' },
                historyOnlyAutoLabel: { zh: '进入版本页时自动只看历史', en: 'Auto-enable "history only" on release pages' },
                savePrefsButton: { zh: '保存当前筛选为偏好', en: 'Save current filters as preference' },
                prefsSavedAlert: { zh: '偏好已保存！', en: 'Preferences saved!' },
                settingsResetButton: { zh: '重置设置', en: 'Reset Settings' },
                resetConfirmationTitle: { zh: '确认重置', en: 'Confirm Reset' },
                resetConfirmationMessage: { zh: '您确定要将所有设置恢复为默认值吗？此操作不可撤销，并将清空您保存的偏好筛选。', en: 'Are you sure you want to reset all settings to their default values? This action cannot be undone and will clear your saved filter preferences.' },
                resetConfirmButton: { zh: '确认重置', en: 'Confirm Reset' },
                settingsAgnosticLabel: { zh: '通用压缩包（.zip/.7z/.rar）无平台信息时：', en: 'When generic archives (.zip/.7z/.rar) have no platform info:' },
                settingsAgnosticAuto: { zh: '自动检测（根据当前操作系统）', en: 'Auto-detect (based on current OS)' },
                settingsAgnosticNone: { zh: '不归类（null）', en: 'No classification (null)' },
                clearHistoryMenuName: { zh: '清空下载历史', en: 'Clear Download History' },
                clearHistoryConfirmTitle: { zh: '确认清空', en: 'Confirm Clear' },
                clearHistoryConfirmMessage: { zh: '将删除所有仓库的下载历史，「当前使用」标记与「只看历史」匹配会一并失效，且无法恢复。', en: 'This deletes the download history of every repository. "In use" badges and "history only" matching stop working, and it cannot be undone.' },
                clearHistoryConfirmButton: { zh: '确认清空', en: 'Clear history' },
                currentChipText: { zh: '当前使用', en: 'Current' },
                inUseChipPrefix: { zh: '使用中', en: 'In use' },
                chipDownloadedAt: { zh: '下载于 {t}', en: 'downloaded at {t}' },
                chipNewerPageTip: { zh: '使用版本下载于 {t}', en: 'In-use version downloaded at {t}' },
                chipOlderPageTip: { zh: '已于 {t} 下载更新版本', en: 'A newer version was downloaded on {t}' },
                settingsDownloadHistoryLabel: { zh: '记录下载历史（记住当前使用版本）', en: 'Record download history (remember current version)' },
                recordOnlyButton: { zh: '仅记录', en: 'Just record' },
                setCurrentButton: { zh: '设为当前', en: 'Set as current' },
                rememberChoiceLabel: { zh: '记住此选择，以后不再询问', en: "Remember my choice, don't ask again" },
                downloadActionLabel: { zh: '下载新版本时的行为', en: 'Action when downloading new version' },
                downloadActionAsk: { zh: '每次询问', en: 'Ask every time' },
                downloadActionSet: { zh: '自动设为当前版本', en: 'Auto set as current' },
                downloadActionRecord: { zh: '仅记录历史', en: 'Just record history' },
                downloadPromptLabel: { zh: '下载旧版/同名资产时弹窗确认', en: 'Prompt when downloading older/same-name assets' },
                promptOlderVersion: { zh: '你正在使用更新的版本 {cur}，是否将本次下载的 {tag} · {asset} 设为当前？', en: 'You are using a newer version {cur}. Set {tag} · {asset} as current?' },
                promptDiffAsset: { zh: '你正在使用 {curAsset}，是否将 {asset} 设为当前？', en: 'You are using {curAsset}. Set {asset} as current?' },
                promptGeneric: { zh: '当前使用 {cur}，是否将 {tag} · {asset} 设为当前？', en: 'Current: {cur}. Set {tag} · {asset} as current?' },
                cancelButton: { zh: '取消', en: 'Cancel' },
            },
            PLATFORMS: [
                { id: 'windows', name: 'Windows', exclusiveFormats: ['.exe', '.msi', '.msix'] },
                { id: 'macos', name: 'MacOS', exclusiveFormats: ['.dmg', '.pkg', '.app.zip', '.app.tar', '.app.tar.gz', '.app.7z'] },
                { id: 'linux', name: 'Linux', exclusiveFormats: ['.deb', '.ddeb', '.rpm', '.appimage', '.flatpak', '.snap', '.tar.gz', '.tar', '.gz', '.bz2', '.xz', '.tar.xz', '.tar.bz2', '.tar.lz', '.pkg.zst'] },
                { id: 'android', name: 'Android', exclusiveFormats: ['.apk', '.aab'] },
                { id: 'ios', name: 'iOS', exclusiveFormats: ['.ipa'] },
                { id: 'other_os', name: '未匹配', exclusiveFormats: [] }
            ],
            ARCH_TAGS_CONFIG: [
                { id: 'x64', name: 'x64' },
                { id: 'x86', name: 'x86' },
                { id: 'arm64', name: 'ARM64' },
                { id: 'arm', name: 'ARM' },
                { id: 'oth', name: 'OTH' }
            ],
            SUPPLEMENTARY_FILTERS: [
                { id: 'language', stateKey: 'filterMatchLanguage' },
                { id: 'resolution', stateKey: 'filterMatchResolution' },
                { id: 'keyword', stateKey: 'hideByKeyword' },
                { id: 'source', stateKey: 'hideSourceCode' }
            ],
            SOURCE_CODE_KEYWORDS: ['source code (zip)', 'source code (tar.gz)'],
            HIDDEN_KEYWORDS_DEFAULT: [
                '.blockmap', '.sig', '.asc', '.sha256', '.md5', 'sha1', 'sha512',
                '.pdb', '.sym', '.debug', '.map', '.symbols', '.dSYM', 'vendor'
            ],
            AGNOSTIC_CONTAINERS: ['.zip', '.7z', '.rar'],
            LANGUAGES: {
                'zh-hans': { name: '简体中文', keywords: ['zh-cn', 'zh-hans', 'chinese simplified', 'chs', '简体', '简中'] },
                'zh-hant': { name: '繁體中文', keywords: ['zh-tw', 'zh-hk', 'zh-hant', 'chinese traditional', 'cht', '繁體', '正體', '繁中'] },
                'en': { name: 'English', keywords: ['en', 'english', 'eng'] }, 'fr': { name: 'Français', keywords: ['fr', 'french', 'français', 'fra'] },
                'de': { name: 'Deutsch', keywords: ['de', 'german', 'deutsch', 'ger', 'deu'] }, 'ru': { name: 'Русский', keywords: ['ru', 'russian', 'русский', 'rus'] },
                'ja': { name: '日本語', keywords: ['ja', 'japanese', '日本語', 'jpn', 'nihongo'] }, 'ko': { name: '한국어', keywords: ['ko', 'korean', '한국어', 'kor', 'hanguk'] },
                'it': { name: 'Italiano', keywords: ['it', 'italian', 'italiano', 'ita'] }, 'es': { name: 'Español', keywords: ['es', 'spanish', 'español', 'spa'] },
                'pt': { name: 'Português', keywords: ['pt', 'portuguese', 'português', 'por'] }, 'ar': { name: 'العربية', keywords: ['ar', 'arabic', 'العربية', 'ara'] }
            },
            RESOLUTIONS: {
                'hd': { name: 'HD', keywords: ['hd', '720p', '1080p', '1280x720', '1920x1080', 'fhd', '2k', '1440p', 'qhd', '4k', '2160p', 'uhd'] },
                'sd': { name: '常规', keywords: ['sd', '480p', '360p', 'standard definition'] }
            },
            CLASS_NAMES: {
                TOGGLE_BUTTON: 'ghre-toggle-button', EXPANDED: 'ghre-expanded', FILTER_CONTAINER: 'ghre-filter-interaction-wrapper',
                FILTER_BUTTON: 'ghre-filter-button', PLATFORM_OPTIONS: 'ghre-platform-options', PLATFORM_OPTIONS_INNER: 'ghre-platform-options-inner',
                PLATFORM_OPTIONS_GRID: 'ghre-platform-options-grid', PLATFORM_OPTIONS_OPEN: 'ghre-dropdown-open', PLATFORM_OPTION: 'ghre-platform-option',
                ARCH_TAG_CONTAINER: 'ghre-arch-tag-container', ARCH_TAG: 'ghre-arch-tag',
                KEYWORD_TOGGLE_OPTION: 'ghre-keyword-toggle-option', OPTIONS_SEPARATOR: 'ghre-options-separator', OPTIONS_TITLE: 'ghre-options-title', SELECTED: 'ghre-selected',
                HIDDEN_ASSET: 'ghre-hidden-asset', HIDDEN_ASSET_COUNTER: 'ghre-hidden-asset-counter', SUMMARY_MARKER_ICON: 'ghre-summary-marker-icon',
                AVAILABILITY_DOT: 'ghre-availability-dot', ACTION_BUTTON: 'ghre-action-button', SETTINGS_PANEL: 'ghre-settings-panel',
                SETTINGS_OVERLAY: 'ghre-settings-overlay', SETTINGS_TITLE: 'ghre-settings-title', SETTINGS_FORM_GROUP: 'ghre-form-group',
                SETTINGS_LABEL: 'ghre-settings-label', SETTINGS_INPUT: 'ghre-settings-input', SETTINGS_TEXTAREA: 'ghre-settings-textarea',
                SETTINGS_ACTIONS: 'ghre-settings-actions', SETTINGS_BUTTON: 'ghre-settings-button',
                ASSET_LIST_LOADING: 'ghre-assets-loading', POPUP_HEADER: 'ghre-popup-header',
                POPUP_SETTINGS_BTN: 'ghre-popup-settings-btn', POPUP_HISTORY_BTN: 'ghre-popup-history-btn', POPUP_FILTER_BTN: 'ghre-popup-filter-btn',
                POPUP_HEADER_ACTIONS: 'ghre-popup-header-actions',
                FILTER_BUTTON_ICON: 'ghre-filter-button-icon', FILTER_BUTTON_TEXT: 'ghre-filter-button-text',
                HISTORY_VIEW: 'ghre-history-view', HISTORY_VIEW_OPEN: 'ghre-history-view-open', HISTORY_LIST: 'ghre-history-list',
                HISTORY_ROW: 'ghre-history-row', HISTORY_ROW_MAIN: 'ghre-history-row-main', HISTORY_TAG: 'ghre-history-tag',
                HISTORY_ASSET: 'ghre-history-asset', HISTORY_META: 'ghre-history-meta', HISTORY_TIME: 'ghre-history-time',
                HISTORY_CURRENT: 'ghre-history-current', HISTORY_EMPTY: 'ghre-history-empty',
                DOWNLOAD_BADGE: 'ghre-download-badge',
                DOWNLOAD_BADGE_CURRENT: 'ghre-download-badge-current', DOWNLOAD_BADGE_NEWER: 'ghre-download-badge-newer',
                DOWNLOAD_CHIP: 'ghre-download-chip',
                DOWNLOAD_TOAST: 'ghre-dl-toast', DOWNLOAD_TOAST_BTN: 'ghre-dl-toast-btn',
                DOWNLOAD_TOAST_REMEMBER: 'ghre-dl-toast-remember', STATUS_TARGET: 'ghre-status-target',
                RESET_CONFIRM_DIALOG: 'ghre-reset-confirm-dialog',
                CONFIRM_DIALOG: 'ghre-confirm-dialog',
            },
            SELECTORS: {
                ASSET_ROW: '.Box-row, .release-asset', ASSET_LIST_CONTAINER: '.Box--condensed ul, .release-assets',
                MAIN_CONTENT: '#repo-content-pjax-container, main#main-content, main', ASSETS_SUMMARY: 'summary[data-target="details-toggle.summaryTarget"]',
                ASSET_DOWNLOAD_LINK: 'a[href*="/download/"]',
                DOWNLOAD_LINK: 'a[href*="/releases/download/"]', RELEASE_NAV_ITEM: 'li[data-item-id^="release-"]',
                RELEASE_NAV_LINK: 'a[href^="#release-"]',
                RELEASE_TAG_TITLE_LINK: '.f1.text-bold.d-inline a[href*="/releases/tag/"]',
                FILTER_COUNTER: '[data-ghre-filter-counter="true"]',
                RELEASE_NOTES_PANEL: ':is([data-test-selector="body-content"].markdown-body, .markdown-body.tmp-my-3, .markdown-body.my-3)',
                SETTINGS_MAX_HEIGHT_INPUT: '#ghreMaxHeightInput', SETTINGS_HIDDEN_RULES_TEXTAREA: '#ghreHiddenRulesTextarea',
                SETTINGS_CLICK_OUTSIDE_CHECKBOX: '#ghreClickOutsideCheckbox',
                SETTINGS_SAVE_BUTTON: 'button[data-action="save"]', SETTINGS_CANCEL_BUTTON: 'button[data-action="cancel"]',
                SETTINGS_RESET_BUTTON: 'button[data-action="reset"]',
                FIRST_FOCUSABLE_OPTION: '[role="checkbox"]:not([data-available="false"])',
            },
        },

        icons: {
            filter: `<svg aria-hidden="true" height="16" viewBox="0 0 16 16" version="1.1" width="16" data-view-component="true" class="octicon octicon-filter mr-2"><path d="M.75 3h14.5a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1 0-1.5ZM3 7.75A.75.75 0 0 1 3.75 7h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 3 7.75Zm3 4a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z"></path></svg>`,
            history: `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" height="16" viewBox="0 0 16 16" width="16" class="octicon octicon-history mr-2"><path d="m.427 1.927 1.215 1.215a8.002 8.002 0 1 1-1.6 5.685.75.75 0 1 1 1.493-.154 6.5 6.5 0 1 0 1.18-4.458l1.358 1.358A.25.25 0 0 1 3.896 6H.25A.25.25 0 0 1 0 5.75V2.104a.25.25 0 0 1 .427-.177ZM7.75 4a.75.75 0 0 1 .75.75v2.992l2.028.812a.75.75 0 0 1-.557 1.392l-2.5-1A.751.751 0 0 1 7 8.25v-3.5A.75.75 0 0 1 7.75 4Z"></path></svg>`,
            checkbox_checked: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-9 14l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>`,
            checkbox_unchecked: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/></svg>`,
            disclosure_triangle_right_svg: `<svg class="octicon octicon-triangle-right" viewBox="0 0 16 16" version="1.1" width="16" height="16" aria-hidden="true"><path d="M6.427 4.427l3.396 3.396a.25.25 0 010 .354l-3.396 3.396A.25.25 0 016 11.396V4.604a.25.25 0 01.427-.177z"></path></svg>`,
            gear: `<svg aria-hidden="true" focusable="false" class="octicon octicon-gear" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" display="inline-block" overflow="visible" style="vertical-align: text-bottom;"><path d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 10.16 1.29l.288 1.107c.018.066.079.158.212.224.231.114.454.243.668.386.123.082.233.09.299.071l1.103-.303c.644-.176 1.392.021 1.82.63.27.385.506.792.704 1.218.315.675.111 1.422-.364 1.891l-.814.806c-.049.048-.098.147-.088.294.016.257.016.515 0 .772-.01.147.038.246.088.294l.814.806c.475.469.679 1.216.364 1.891a7.977 7.977 0 0 1-.704 1.217c-.428.61-1.176.807-1.82.63l-1.102-.302c-.067-.019-.177-.011-.3.071a5.909 5.909 0 0 1-.668.386c-.133.066-.194.158-.211.224l-.29 1.106c-.168.646-.715 1.196-1.458 1.26a8.006 8.006 0 0 1-1.402 0c-.743-.064-1.289-.614-1.458-1.26l-.289-1.106c-.018-.066-.079-.158-.212-.224a5.738 5.738 0 0 1-.668-.386c-.123-.082-.233-.09-.299-.071l-1.103.303c-.644.176-1.392-.021-1.82-.63a8.12 8.12 0 0 1-.704-1.218c-.315-.675-.111-1.422.363-1.891l.815-.806c.05-.048.098-.147.088-.294a6.214 6.214 0 0 1 0-.772c.01-.147-.038-.246-.088-.294l-.815-.806C.635 6.045.431 5.298.746 4.623a7.92 7.92 0 0 1 .704-1.217c.428-.61 1.176-.807 1.82-.63l1.102.302c.067.019.177.011.3-.071.214-.143.437-.272.668-.386.133-.066.194-.158.211-.224l.29-1.106C6.009.645 6.556.095 7.299.03 7.53.01 7.764 0 8 0Zm-.571 1.525c-.036.003-.108.036-.137.146l-.289 1.105c-.147.561-.549.967-.998 1.189-.173.086-.34.183-.5.29-.417.278-.97.423-1.529.27l-1.103-.303c-.109-.03-.175.016-.195.045-.22.312-.412.644-.573.99-.014.031-.021.11.059.19l.815.806c.411.406.562.957.53 1.456a4.709 4.709 0 0 0 0 .582c.032.499-.119 1.05-.53 1.456l-.815.806c-.081.08-.073.159-.059.19.162.346.353.677.573.989.02.03.085.076.195.046l1.102-.303c.56-.153 1.113-.008 1.53.27.161.107.328.204.501.29.447.222.85.629.997 1.189l.289 1.105c.029.109.101.143.137.146a6.6 6.6 0 0 0 1.142 0c.036-.003.108-.036.137-.146l.289-1.105c.147-.561.549-.967.998-1.189.173-.086.34-.183.5-.29.417-.278.97-.423 1.529-.27l1.103.303c.109.029.175-.016.195-.045.22-.313.411-.644.573-.99.014-.031.021-.11-.059-.19l-.815-.806c-.411-.406-.562-.957-.53-1.456a4.709 4.709 0 0 0 0-.582c-.032-.499.119-1.05.53-1.456l.815-.806c.081-.08.073-.159.059-.19a6.464 6.464 0 0 0-.573-.989c-.02-.03-.085-.076-.195-.046l-1.102.303c-.56.153-1.113.008-1.53-.27a4.44 4.44 0 0 0-.501-.29c-.447-.222-.85-.629-.997-1.189l-.289-1.105c-.029-.11-.101-.143-.137-.146a6.6 6.6 0 0 0-1.142 0ZM11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9.5 8a1.5 1.5 0 1 0-3.001.001A1.5 1.5 0 0 0 9.5 8Z"></path></svg>`,
        },

        platformArchRules: {
            windows: { keywords: ['windows', 'win', 'win7', 'win10', 'win11', 'win32', 'win64', 'winarm64', 'windows7', 'windows10', 'windows11'], arch: { x64: ['win64', '64-bit', 'x64', 'amd64', 'x86_64'], x86: ['win32', '32-bit', 'x86', 'ia32', 'i386', 'i686', '386'], arm64: ['arm64', 'winarm64'], oth: ['avx', 'avx2', 'avx512', 'sse', 'sse2', 'sse3', 'ssse3', 'sse4', 'sse4.1', 'sse4.2'] } },
            macos: { keywords: ['mac', 'macos', 'osx', 'darwin', 'universal'], arch: { x64: ['x64', 'amd64', 'intel', 'x86_64'], arm64: ['arm64', 'aarch64'] } },
            linux: { keywords: ['linux', 'linux64', 'alpine'], arch: { x64: ['x64', 'amd64', 'x86_64'], x86: ['x86', 'i386', 'i686', '386'], arm64: ['arm64', 'aarch64'], arm: ['armv7', 'armv6', 'armv5', 'armhf'] , oth:['risc-v', 'riscv', 'riscv64', 'powerpc', 'ppc64le', 'power', 'mips', 'mips64', 'mipsle', 's390x', 'loong64', 'avx', 'avx2', 'avx512', 'sse', 'sse2', 'sse3', 'ssse3'] } },
            android: { keywords: ['android'], arch: { arm64: ['arm64', 'arm64-v8a', 'aarch64'], arm: ['armeabi', 'armeabi-v7a'], x64: ['x64', 'x86_64', 'amd64'], x86: ['x86'] } },
            ios: { keywords: ['ios'], arch: { arm64: ['arm64', 'aarch64'], arm: ['arm'] } },
            other_os: { keywords: ['freebsd', 'netbsd', 'openbsd', 'solaris', 'plan9', 'sunos', 'bsd', 'aix', 'ppc64'] }
        },

        utils: {
            keywordRegexCache: new Map(),
            maxCacheSize: 100,
            hiddenRulesCache: new Map(),
            maxHiddenRulesCacheSize: 50,

            createElement(tag, options = {}) {
                try {
                    const el = document.createElement(tag);
                    for (const key in options) {
                        if (key === 'className') { el.className = options[key]; }
                        else if (key === 'textContent') { el.textContent = options[key]; }
                        else if (key === 'style') { Object.assign(el.style, options[key]); }
                        else if (key === 'dataset') { for (const dataKey in options.dataset) { el.dataset[dataKey] = options.dataset[dataKey]; } }
                        else { el.setAttribute(key, options[key]); }
                    }
                    return el;
                } catch (error) {
                    console.error(`[GRNE] Failed to create element <${tag}>:`, error);
                    return null;
                }
            },
            getText(key) {
                const GRE = GithubReleaseEnhancer;
                const textObject = GRE.config.texts[key];
                if (!textObject) return key;
                return textObject[GRE.store.state.isChinese ? 'zh' : 'en'] || textObject.en || key;
            },
            escapeRegExp(string) {
                return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            },
            getKeywordRegex(kw) {
                if (kw.length > 100) return NEVER_MATCHES;

                let regex = this.keywordRegexCache.get(kw);
                if (regex) return regex;

                regex = new RegExp(`(^|[^a-z0-9])${this.escapeRegExp(kw)}([^a-z0-9]|$)`, 'i');

                if (this.keywordRegexCache.size >= this.maxCacheSize) {
                    const oldestKey = this.keywordRegexCache.keys().next().value;
                    this.keywordRegexCache.delete(oldestKey);
                }
                this.keywordRegexCache.set(kw, regex);
                return regex;
            },
            archKeywordBlocked(archKey, kw, text, checkX86_64 = true, hasX64 = null) {
                const x64Matched = hasX64 === null
                    ? (this.getKeywordRegex('x64').test(text) || this.getKeywordRegex('amd64').test(text))
                    : hasX64;
                if (archKey === 'x86') {
                    if (kw === 'win32') return x64Matched;
                    return checkX86_64 ? (x64Matched || this.getKeywordRegex('x86_64').test(text)) : x64Matched;
                }
                if (archKey === 'arm') {
                    return this.getKeywordRegex('arm64').test(text) || this.getKeywordRegex('aarch64').test(text);
                }
                return false;
            },
            parseHiddenRule(pattern) {
                if (typeof pattern !== 'string') return null;
                const trimmed = pattern.trim();
                if (!trimmed) return null;

                if (trimmed.startsWith('regex:')) {
                    const regexBody = trimmed.slice(6).trim();
                    if (!regexBody) return null;
                    try {
                        return { type: 'regex', value: new RegExp(regexBody, 'i') };
                    } catch (e) {
                        console.warn(`[GRNE] 隐藏规则已跳过(正则非法): ${trimmed}`, e);
                        return null;
                    }
                }

                if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
                    const lastSlash = trimmed.lastIndexOf('/');
                    const body = trimmed.slice(1, lastSlash);
                    const rawFlags = trimmed.slice(lastSlash + 1);
                    const flags = rawFlags ? rawFlags.replace(/[gy]/g, '') : 'i';
                    try {
                        return { type: 'regex', value: new RegExp(body, flags) };
                    } catch (e) {
                        console.warn(`[GRNE] 隐藏规则已跳过(正则或标志非法): ${trimmed}`, e);
                        return null;
                    }
                }

                const lower = trimmed.toLowerCase();
                if (lower.startsWith('suffix:')) {
                    const suffix = lower.slice(7).trim();
                    return suffix ? { type: 'suffix', value: suffix } : null;
                }

                if (lower.startsWith('word:')) {
                    const word = lower.slice(5).trim();
                    return word ? { type: 'word', value: word } : null;
                }

                if (lower.startsWith('.')) {
                    return { type: 'suffix', value: lower };
                }

                return { type: 'word', value: lower };
            },
            getHiddenRules(patterns) {
                if (!Array.isArray(patterns) || patterns.length === 0) return [];

                const cacheKey = patterns.join('\u0001');
                const cached = this.hiddenRulesCache.get(cacheKey);
                if (cached) return cached;

                const rules = patterns.map(pattern => this.parseHiddenRule(pattern)).filter(Boolean);
                if (this.hiddenRulesCache.size >= this.maxHiddenRulesCacheSize) {
                    const oldestKey = this.hiddenRulesCache.keys().next().value;
                    this.hiddenRulesCache.delete(oldestKey);
                }
                this.hiddenRulesCache.set(cacheKey, rules);
                return rules;
            },
            matchesHiddenRule(lowerName, rule) {
                if (!rule) return false;
                if (rule.type === 'suffix') return lowerName.endsWith(rule.value);
                if (rule.type === 'regex') return rule.value.test(lowerName);
                if (rule.type === 'word') return this.getKeywordRegex(rule.value).test(lowerName);
                return false;
            },
            matchHiddenRules(lowerName, patterns) {
                const rules = this.getHiddenRules(patterns);
                return rules.some(rule => this.matchesHiddenRule(lowerName, rule));
            },
            getAssetsSignature(assetElements) {
                const S = GithubReleaseEnhancer.config.SELECTORS;
                const names = assetElements.map(el => {
                    const link = el.querySelector(S.ASSET_DOWNLOAD_LINK) || el.querySelector('a');
                    return (link?.textContent || '').trim();
                });
                return `${names.length}::${names.join('|')}`;
            },
            isReleasesPage(path) {
                return /^\/[^\/]+\/[^\/]+\/releases(?:\/.*)?$/.test(path);
            },
            isReleasesListPage(path) {
                return /^\/[^\/]+\/[^\/]+\/releases\/?$/.test(path);
            },
            checkPageType() {
                GithubReleaseEnhancer.store.setState({
                    isMainReleasesPage: this.isReleasesListPage(window.location.pathname)
                });
            },
            getReleasePathInfo(pathname = window.location.pathname) {
                const seg = String(pathname).split('/').filter(Boolean);
                if (seg.length < 4 || seg[2] !== 'releases') return null;
                const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
                const kind = seg[3];
                const repo = `${seg[0]}/${seg[1]}`.toLowerCase();
                if (kind === 'download' && seg.length >= 6) {
                    return { repo, kind, tag: decode(seg.slice(4, -1).join('/')), asset: decode(seg[seg.length - 1]) };
                }
                if (kind === 'tag' && seg.length >= 5) {
                    return { repo, kind, tag: decode(seg.slice(4).join('/')), asset: null };
                }
                return null;
            },
            getCurrentPlatform() {
                try { if (navigator.userAgentData && navigator.userAgentData.platform) { const d = navigator.userAgentData.platform.toLowerCase(); if (d.includes('win')) return 'windows'; if (d.includes('mac')) return 'macos'; if (d.includes('linux')) return 'linux'; if (d.includes('android')) return 'android'; if (d.includes('iphone') || d.includes('ipad') || d.includes('ipod') || d.includes('ios')) return 'ios'; } } catch (e) { /* ignore */ }
                const p = (navigator.platform || '').toLowerCase(); const u = (navigator.userAgent || '').toLowerCase();
                if (p.startsWith('win')) return 'windows'; if (p.startsWith('mac') || p.includes('darwin')) return 'macos'; if (p.startsWith('linux') || p.includes('freebsd')) return 'linux'; if (u.includes('android')) return 'android'; if (u.includes('iphone') || u.includes('ipad') || u.includes('ipod') || p.includes('iphone') || p.includes('ipad') || p.includes('ipod')) return 'ios'; return 'unknown';
            },
            async getCurrentArchitecture() {
                try { if (navigator.userAgentData?.getHighEntropyValues) { const d = await navigator.userAgentData.getHighEntropyValues(['architecture', 'bitness']); const a = d.architecture; const b = d.bitness; if (a === 'arm') return b === '64' ? 'arm64' : 'arm'; if (a === 'x86') return b === '64' ? 'x64' : 'x86'; if (a) return a; } } catch (e) { /* ignore */ }
                return this.getCurrentArchitectureSync();
            },
            getCurrentArchitectureSync() {
                const p = (navigator.platform || '').toLowerCase();
                const u = (navigator.userAgent || '').toLowerCase();
                if (u.includes('arm64') || u.includes('aarch64') || p.includes('arm64') || p.includes('aarch64') || u.includes('armv8')) return 'arm64';
                if (u.includes('win64') || u.includes('x64') || u.includes('amd64') || p.includes('64')) return 'x64';
                if (u.includes('x86') || p.includes('win32') || p.includes('i386') || p.includes('i686')) {
                    if (!u.includes('x64') && !p.includes('64')) return 'x86';
                }
                if (u.includes('arm') || p.includes('armv7') || p.includes('armhf')) {
                    if (!u.includes('arm64') && !p.includes('arm64')) return 'arm';
                }
                return 'unknown';
            },
            getCurrentLanguage() {
                const lang = (navigator.language || navigator.userLanguage || 'en').toLowerCase();
                for (const langCode in GithubReleaseEnhancer.config.LANGUAGES) {
                    if (GithubReleaseEnhancer.config.LANGUAGES[langCode].keywords.some(kw => lang.startsWith(kw) || lang === kw)) {
                        return langCode;
                    }
                }
                return lang.split('-')[0];
            },
            getCurrentResolutionCategory() {
                const height = window.screen.height;
                if (height >= 720) return 'hd';
                return 'sd';
            },
            getReleaseNotesPanels(root = document) {
                return Array.from(root.querySelectorAll(GithubReleaseEnhancer.config.SELECTORS.RELEASE_NOTES_PANEL));
            },
            findClosestReleaseNotesPanel(el) {
                if (!(el instanceof Element)) return null;
                return el.closest(GithubReleaseEnhancer.config.SELECTORS.RELEASE_NOTES_PANEL);
            },
            getParseConfig(state) {
                return {
                    hiddenKeywords: Array.isArray(state.hiddenKeywords) ? state.hiddenKeywords : [],
                    agnosticPlatformMode: state.agnosticPlatformMode || '',
                    currentUserPlatform: state.currentUserPlatform || 'unknown',
                };
            },
            getParseConfigKey(config) {
                if (!config) return '';
                return [
                    (config.hiddenKeywords || []).join('\u0001'),
                    config.agnosticPlatformMode || '',
                    config.currentUserPlatform || '',
                ].join('\u0002');
            },
            parseAssetInfo(text, parseConfig = this.getParseConfig(GithubReleaseEnhancer.store.state)) {
                try {
                    const GRE = GithubReleaseEnhancer;
                    const lowerText = text.replace(/\s+/g, ' ').trim().toLowerCase();
                    const isAgnosticContainer = GRE.config.AGNOSTIC_CONTAINERS.some(ext => lowerText.endsWith(ext));

                    const isSourceCode = GRE.config.SOURCE_CODE_KEYWORDS.includes(lowerText);
                    if (isSourceCode) {
                        return { platform: null, architecture: null, language: null, resolution: null, isSourceCode: true, isByKeyword: false, isAgnosticContainer: false };
                    }

                    const isByKeyword = this.matchHiddenRules(lowerText, parseConfig.hiddenKeywords);
                    let textForDetection = lowerText;
                    if (isByKeyword) {
                        textForDetection = lowerText.replace(/(\.sig|\.asc|\.sha\d+|\.md5|\.blockmap)$/, '');
                    }

                    let detectedPlatform = null, detectedArch = null,
                        detectedLang = null, detectedRes = null;

                    let suffixDetectedPlatform = null;
                    for (const platform of GRE.config.PLATFORMS) {
                        if (platform.exclusiveFormats.some(ext => textForDetection.endsWith(ext))) {
                            suffixDetectedPlatform = platform.id;
                            break;
                        }
                    }

                    let keywordDetectedPlatform = null;
                    let weakPlatform = null;
                    for (const platformId in GRE.platformArchRules) {
                        const matches = GRE.platformArchRules[platformId].keywords
                            .filter(kw => this.getKeywordRegex(kw).test(textForDetection));
                        if (matches.length === 0) continue;
                        if (matches.some(kw => kw !== 'universal')) {
                            keywordDetectedPlatform = platformId;
                            break;
                        }
                        weakPlatform ||= platformId;
                    }
                    detectedPlatform = keywordDetectedPlatform || suffixDetectedPlatform || weakPlatform;

                    if (!detectedPlatform && GRE.config.AGNOSTIC_CONTAINERS.some(ext => textForDetection.endsWith(ext))) {
                        const mode = parseConfig.agnosticPlatformMode;
                        if (mode === 'auto') {
                            const currentPlatform = parseConfig.currentUserPlatform;
                            if (currentPlatform === 'windows' || currentPlatform === 'linux' || currentPlatform === 'macos') {
                                detectedPlatform = currentPlatform;
                            }
                        } else if (mode === 'windows' || mode === 'linux' || mode === 'macos') {
                            detectedPlatform = mode;
                        }
                    }

                    const hasX64Keyword = this.getKeywordRegex('x64').test(textForDetection) || this.getKeywordRegex('amd64').test(textForDetection);
                    const archRules = detectedPlatform ? GRE.platformArchRules[detectedPlatform]?.arch : null;
                    if (archRules) {
                        const archCheckOrder = GRE.config.ARCH_CHECK_ORDER;
                        for (const archKey of archCheckOrder) {
                            if (Object.prototype.hasOwnProperty.call(archRules, archKey)) {
                                const keywords = archRules[archKey];
                                if (keywords.some(kw => {
                                    if (this.archKeywordBlocked(archKey, kw, textForDetection, true, hasX64Keyword)) return false;
                                    return this.getKeywordRegex(kw).test(textForDetection);
                                })) {
                                    detectedArch = archKey;
                                    break;
                                }
                            }
                        }
                    }

                    if (!detectedArch) {
                        if (!this._cachedGeneralArchMap) {
                            const map = {};
                            Object.values(GRE.platformArchRules).forEach(rule => {
                                if (rule.arch) {
                                    Object.keys(rule.arch).forEach(archKey => {
                                        if (!map[archKey]) map[archKey] = new Set();
                                        rule.arch[archKey].forEach(kw => map[archKey].add(kw));
                                    });
                                }
                            });
                            const priorityOrder = GRE.config.ARCH_CHECK_ORDER;
                            const finalMap = {};
                            priorityOrder.forEach(key => { if (map[key]) finalMap[key] = Array.from(map[key]); });

                            this._cachedGeneralArchMap = finalMap;
                            this._cachedArchDetectionOrder = priorityOrder.filter(k => finalMap[k]);
                        }

                        for (const arch of this._cachedArchDetectionOrder) {
                            if (this._cachedGeneralArchMap[arch].some(kw => {
                                const regex = this.getKeywordRegex(kw);
                                if (this.archKeywordBlocked(arch, kw, textForDetection, false, hasX64Keyword)) return false;
                                return regex.test(textForDetection);
                            })) {
                                detectedArch = arch;
                                break;
                            }
                        }
                    }

                    for (const langCode in GRE.config.LANGUAGES) {
                        if (GRE.config.LANGUAGES[langCode].keywords.some(kw => this.getKeywordRegex(kw).test(textForDetection))) {
                            detectedLang = langCode;
                            break;
                        }
                    }
                    for (const resCode in GRE.config.RESOLUTIONS) {
                        if (GRE.config.RESOLUTIONS[resCode].keywords.some(kw => this.getKeywordRegex(kw).test(textForDetection))) {
                            detectedRes = resCode;
                            break;
                        }
                    }

                    const groupKey = this.getNormalizedGroupName(text);
                    return { platform: detectedPlatform, architecture: detectedArch, language: detectedLang, resolution: detectedRes, isSourceCode: false, isByKeyword: isByKeyword, isAgnosticContainer, groupKey };
                } catch (error) {
                    console.error(`[GRNE@${location.pathname}] Error parsing asset info:`, error, 'Input text:', text);
                    return { platform: null, architecture: null, language: null, resolution: null, isSourceCode: false, isByKeyword: false, isAgnosticContainer: false, groupKey: null };
                }
            },
            getBestMatchScore(info, state) {
                const S = GithubReleaseEnhancer.config.BEST_MATCH_SCORES;
                let score = 0;

                if (state.selectedPlatforms.size > 0) {
                    if (info.platform && state.selectedPlatforms.has(info.platform)) {
                        score += S.PLATFORM_MATCH;
                    } else if (info.platform === null && info.isAgnosticContainer) {
                        score += S.PLATFORM_AGNOSTIC;
                    }
                }

                if (state.selectedArchs.size > 0) {
                    if (info.architecture && state.selectedArchs.has(info.architecture)) {
                        score += S.ARCH_MATCH;
                    } else if (info.architecture === null) {
                        score += S.ARCH_UNKNOWN;
                    }
                }

                if (state.filterMatchLanguage) {
                    if (info.language && info.language === state.currentUserLanguage) {
                        score += S.LANGUAGE_MATCH;
                    } else if (info.language === null) {
                        score += S.LANGUAGE_UNKNOWN;
                    }
                }

                if (state.filterMatchResolution) {
                    if (info.resolution && info.resolution === state.currentUserResolutionCategory) {
                        score += S.RESOLUTION_MATCH;
                    } else if (info.resolution === null) {
                        score += S.RESOLUTION_UNKNOWN;
                    }
                }

                if (info.isByKeyword && state.hideByKeyword !== false) {
                    score += S.KEYWORD_PENALTY;
                }

                return score;
            },
            getNormalizedGroupName(name) {
                const GRE = GithubReleaseEnhancer;

                if (!this._groupingKeywordRegexes) {
                    const keywordSet = new Set();

                    Object.values(GRE.platformArchRules).forEach(platform => {
                        platform.keywords.forEach(k => keywordSet.add(k));
                        if (platform.arch) {
                            Object.values(platform.arch).forEach(archList => {
                                archList.forEach(k => keywordSet.add(k));
                            });
                        }
                    });

                    const keywords = Array.from(keywordSet).sort((a, b) => b.length - a.length);
                    this._groupingKeywordRegexes = new Map(
                        keywords.map(kw => [kw, new RegExp(`(^|[^a-z0-9])${GRE.utils.escapeRegExp(kw)}([^a-z0-9]|$)`, 'g')])
                    );
                }

                let lower = name.toLowerCase();

                for (const regex of this._groupingKeywordRegexes.values()) {
                    lower = lower.replace(regex, '$1$2');
                }

                lower = lower.replace(/[._-]{2,}/g, '.').replace(/^[._-]+|[._-]+$/g, '');
                return lower;
            },
        },

        ui: {
            styles: {
                commonStylesTemplate() {
                    const GRE = GithubReleaseEnhancer; const C = GRE.config; const CN = C.CLASS_NAMES;
                    return `
                        :root { --ghre-notes-max-height: ${GRE.store.state.releaseNotesMaxHeight || C.RELEASE_NOTES_MAX_HEIGHT_DEFAULT}px; }
                        .${CN.FILTER_CONTAINER} { position: relative; display: inline-flex; align-items: center; margin-left: auto; }
                        .${CN.PLATFORM_OPTIONS} { background-color: var(--overlay-bgColor); border: 0; border-radius: var(--borderRadius-large); box-shadow: var(--shadow-floating-small); position: absolute; right: 0; top: 100%; margin-top: 4px; z-index: 100; display: none; width: max-content; min-width: min(280px, calc(100vw - 32px)); max-width: calc(100vw - 32px); }
                        .${CN.PLATFORM_OPTIONS_INNER} { padding: 4px; display: flex; flex-direction: column; gap: 2px; }
                        .${CN.POPUP_HEADER} { display: flex; justify-content: space-between; align-items: center; padding: 4px 8px; }
                        .${CN.POPUP_SETTINGS_BTN}, .${CN.POPUP_HISTORY_BTN}, .${CN.POPUP_FILTER_BTN} { background: none; border: none; cursor: pointer; color: var(--fgColor-muted); padding: 4px; line-height: 0; border-radius: 4px; }
                        .${CN.POPUP_SETTINGS_BTN}:hover, .${CN.POPUP_HISTORY_BTN}:hover, .${CN.POPUP_FILTER_BTN}:hover { background-color: var(--bgColor-muted); color: var(--fgColor-default); }
                        .${CN.PLATFORM_OPTIONS_GRID} { display: grid; grid-template-columns: repeat(2, 1fr); gap: 1px 8px; }
                        .${CN.FILTER_CONTAINER}.${CN.PLATFORM_OPTIONS_OPEN} .${CN.PLATFORM_OPTIONS} { display: block; }
                        .${CN.OPTIONS_TITLE} { padding: 4px 8px; font-size: 12px; font-weight: bold; color: var(--fgColor-muted); text-transform: uppercase; display: block; pointer-events: none; grid-column: 1 / -1; }
                        .ghre-action-buttons-container { grid-column: 1 / -1; display: flex; gap: 8px; padding: 2px 8px; }
                        .${CN.ACTION_BUTTON} { flex: 1 1 0; padding: 5px; font-size: 12px; }
                        .${CN.POPUP_HEADER_ACTIONS} { display: inline-flex; align-items: center; }
                        .${CN.HISTORY_VIEW} { display: none; flex-direction: column; gap: 2px; }
                        .${CN.PLATFORM_OPTIONS}.${CN.HISTORY_VIEW_OPEN} .${CN.HISTORY_VIEW} { display: flex; }
                        .${CN.PLATFORM_OPTIONS}.${CN.HISTORY_VIEW_OPEN} .${CN.PLATFORM_OPTIONS_GRID} { display: none; }
                        .${CN.HISTORY_LIST} { display: flex; flex-direction: column; gap: 2px; padding: 2px; }
                        .${CN.HISTORY_ROW} { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; border-radius: 4px; }
                        .${CN.HISTORY_ROW}:hover { background-color: var(--bgColor-muted); }
                        .${CN.HISTORY_ROW_MAIN} { display: flex; flex-direction: column; min-width: 0; }
                        .${CN.HISTORY_TAG} { font-size: 12px; font-weight: 600; color: var(--fgColor-default); }
                        .${CN.HISTORY_ASSET} { font-size: 12px; color: var(--fgColor-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                        .${CN.HISTORY_META} { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0; }
                        .${CN.HISTORY_TIME} { font-size: 12px; color: var(--fgColor-muted); }
                        .${CN.HISTORY_CURRENT} { font-size: 11px; line-height: 16px; color: var(--fgColor-accent); border: 1px solid currentColor; border-radius: 999px; padding: 0 6px; }
                        .${CN.HISTORY_EMPTY} { padding: 8px; font-size: 12px; color: var(--fgColor-muted); text-align: center; }
                        ${C.SELECTORS.ASSETS_SUMMARY} { display: flex !important; align-items: center !important; width: 100%; }
                        .${CN.SUMMARY_MARKER_ICON} { margin-right: 4px; transition: transform 0.15s ease-in-out; flex-shrink: 0; display: inline-flex; align-items: center; color: var(--fgColor-muted); }
                        details[open] > summary .${CN.SUMMARY_MARKER_ICON} { transform: rotate(90deg); }
                        .${CN.HIDDEN_ASSET_COUNTER} { margin-left: 4px; }
                        ${C.SELECTORS.RELEASE_NOTES_PANEL} { position: relative; max-height: var(--ghre-notes-max-height); overflow: hidden; transition: max-height 0.3s ease-in-out; padding-bottom: 40px; }
                        ${C.SELECTORS.RELEASE_NOTES_PANEL}.${CN.EXPANDED} { max-height: none; padding-bottom: 0; }
                        .${CN.TOGGLE_BUTTON} { position: absolute; bottom: 0; left: 0; right: 0; width: 100%; height: 40px; box-sizing: border-box; padding: 10px; margin: 0; text-align: center; cursor: pointer; font-weight: var(--font-weight-bold, 600); color: var(--fgColor-accent); background: none; border: none; }
                        ${C.SELECTORS.RELEASE_NOTES_PANEL}:not(.${CN.EXPANDED}) .${CN.TOGGLE_BUTTON} { background: linear-gradient(to top, var(--bgColor-default), transparent); }
                        ${C.SELECTORS.RELEASE_NOTES_PANEL}.${CN.EXPANDED} .${CN.TOGGLE_BUTTON} { position: static; margin-top: 16px; height: auto; padding: 8px 0; border-top: 1px solid var(--borderColor-default); }
                        .${CN.TOGGLE_BUTTON}:hover { text-decoration: underline; }
                        .${CN.PLATFORM_OPTION}, .${CN.KEYWORD_TOGGLE_OPTION} { display: flex; align-items: center; font-size: 13px; color: var(--fgColor-default); white-space: nowrap; cursor: pointer; padding: 4px 8px; gap: 6px; transition: background-color 0.1s ease, color 0.1s ease; border-radius: 4px; }
                        .${CN.PLATFORM_OPTION}:hover, .${CN.KEYWORD_TOGGLE_OPTION}:hover { background-color: var(--bgColor-accent-muted); }
                        .${CN.PLATFORM_OPTION}.${CN.SELECTED}, .${CN.KEYWORD_TOGGLE_OPTION}.${CN.SELECTED} { background-color: var(--bgColor-accent-emphasis); color: var(--fgColor-onEmphasis); font-weight: var(--font-weight-bold, 600); }
                        .${CN.PLATFORM_OPTION} svg, .${CN.KEYWORD_TOGGLE_OPTION} svg { width: 16px; height: 16px; flex-shrink: 0; color: var(--fgColor-muted); }
                        .${CN.PLATFORM_OPTION}.${CN.SELECTED} svg, .${CN.KEYWORD_TOGGLE_OPTION}.${CN.SELECTED} svg { color: var(--fgColor-onEmphasis); }
                        .${CN.AVAILABILITY_DOT} { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; margin-left: auto; }
                        .${CN.AVAILABILITY_DOT}[data-available="true"] { background-color: var(--bgColor-success-emphasis); }
                        .${CN.AVAILABILITY_DOT}[data-available="false"] { background-color: var(--bgColor-danger-emphasis); }
                        .${CN.PLATFORM_OPTION}[data-available="false"], .${CN.KEYWORD_TOGGLE_OPTION}[data-available="false"] { color: var(--fgColor-disabled); cursor: not-allowed; pointer-events: none; opacity: 0.7; }
                        .${CN.PLATFORM_OPTION}[data-available="false"]:hover, .${CN.KEYWORD_TOGGLE_OPTION}[data-available="false"]:hover { background-color: transparent; }
                        .${CN.OPTIONS_SEPARATOR} { border-top: 1px solid var(--borderColor-muted); margin: 4px 0; grid-column: 1 / -1; }
                        .${CN.ARCH_TAG_CONTAINER} { display: flex; flex-wrap: wrap; justify-content: space-around; gap: 6px; padding: 4px 8px 2px 8px; grid-column: 1 / -1; }
                        .${CN.ARCH_TAG} { flex-grow: 1; text-align: center; padding: 4px 8px; border: 1px solid var(--borderColor-muted); border-radius: 20px; background: transparent; color: var(--fgColor-default); font: inherit; font-size: 12px; cursor: pointer; transition: border-color 0.15s ease, background-color 0.15s ease; user-select: none; }
                        .${CN.PLATFORM_OPTION}:focus-visible, .${CN.KEYWORD_TOGGLE_OPTION}:focus-visible, .${CN.ARCH_TAG}:focus-visible, .${CN.POPUP_SETTINGS_BTN}:focus-visible, .${CN.POPUP_HISTORY_BTN}:focus-visible, .${CN.POPUP_FILTER_BTN}:focus-visible { outline: 2px solid var(--fgColor-accent); outline-offset: 2px; }
                        .${CN.ARCH_TAG}:hover { border-color: var(--fgColor-accent); }
                        .${CN.ARCH_TAG}.${CN.SELECTED} { background-color: var(--bgColor-accent-emphasis); color: var(--fgColor-onEmphasis); border-color: var(--bgColor-accent-emphasis); font-weight: 600; }
                        .${CN.ARCH_TAG}[data-available="false"] { color: var(--fgColor-disabled); border-color: var(--borderColor-default); background-color: var(--bgColor-disabled); cursor: not-allowed; pointer-events: none; opacity: 0.6; }
                        .${CN.HIDDEN_ASSET} { display: none !important; }
                        .${CN.SETTINGS_OVERLAY} { border: 0; padding: 0; background: transparent; max-width: none; max-height: none; }
                        .${CN.SETTINGS_OVERLAY}[open] { position: fixed; top: 0; left: 0; width: 100%; height: 100%; margin: 0; display: flex; align-items: center; justify-content: center; }
                        .${CN.SETTINGS_OVERLAY}::backdrop { background-color: var(--overlay-backdrop-bgColor, rgba(0,0,0,0.5)); }
                        .${CN.SETTINGS_PANEL} { position: relative; background-color: var(--overlay-bgColor); padding: 24px; border: 0; border-radius: 12px; box-shadow: var(--shadow-floating-large); min-width: 300px; max-width: 500px; width: 90%; max-height: 90vh; overflow-y: auto; }
                        .${CN.SETTINGS_TITLE} { font-size: 16px; font-weight: 600; margin-bottom: 16px; color: var(--fgColor-default); }
                        .${CN.SETTINGS_FORM_GROUP} { margin-bottom: 16px; } .${CN.SETTINGS_LABEL} { display: block; margin-bottom: 8px; font-weight: normal; color: var(--fgColor-muted); }
                        .ghre-checkbox-group, .ghre-radio-group { display: flex; align-items: center; gap: 8px; }
                        .ghre-radio-group-container { display: flex; flex-direction: row; align-items: center; gap: 16px; flex-wrap: wrap; }
                        .ghre-pref-group { display: flex; align-items: center; gap: 4px; }
                        .${CN.SETTINGS_INPUT}, .${CN.SETTINGS_TEXTAREA} { width: 100%; padding: 8px 12px; background-color: var(--bgColor-default); border-color: var(--borderColor-default); border-radius: 6px; border-style: solid; border-width: 1px; box-sizing: border-box; color: var(--fgColor-default); }
                        .${CN.SETTINGS_TEXTAREA} { min-height: 60px; resize: vertical; } .${CN.SETTINGS_ACTIONS} { margin-top: 24px; display: flex; justify-content: flex-end; gap: 8px; }
                        .${CN.RESET_CONFIRM_DIALOG}, .${CN.CONFIRM_DIALOG} { position: fixed; top: 50%; left: 50%; margin: 0; transform: translate(-50%, -50%); background-color: var(--bgColor-default); border: 1px solid var(--borderColor-danger); border-radius: 8px; box-shadow: var(--shadow-floating-large); padding: 16px; width: 90%; max-width: 400px; z-index: 2001; flex-direction: column; gap: 12px; }
                        .${CN.RESET_CONFIRM_DIALOG}[open], .${CN.CONFIRM_DIALOG}[open] { display: flex; }
                        .${CN.RESET_CONFIRM_DIALOG}::backdrop, .${CN.CONFIRM_DIALOG}::backdrop { background: transparent; }
                        .ghre-confirm-title { font-size: 16px; font-weight: 600; color: var(--fgColor-danger); }
                        .ghre-confirm-message { font-size: 14px; color: var(--fgColor-default); }
                        .ghre-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
                        ${C.SELECTORS.ASSET_LIST_CONTAINER}.${CN.ASSET_LIST_LOADING} { opacity: 0; transition: opacity 0.2s ease-in-out !important; }
                        ${C.SELECTORS.ASSET_LIST_CONTAINER} { opacity: 1; transition: opacity 0.2s ease-in-out !important; }
                        .${CN.DOWNLOAD_BADGE} { font-size: 12px; line-height: 18px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--borderColor-muted); color: var(--fgColor-muted); white-space: nowrap; }
                        .${CN.DOWNLOAD_BADGE_CURRENT} { color: var(--fgColor-onEmphasis); background-color: var(--bgColor-success-emphasis); border-color: var(--bgColor-success-emphasis); font-weight: 600; }
                        .${CN.DOWNLOAD_BADGE_NEWER} { color: var(--fgColor-accent, #4493f8); background-color: transparent; border-color: var(--borderColor-accent-emphasis, var(--fgColor-accent, #4493f8)); }
                        /* 列表页只标识"当前使用"版本,用文字颜色避免任何伪元素定位问题。
                           font-weight 也写死:GitHub 自己的滚动高亮(--navActive)会来回切字重,
                           只染色的情况下标记看起来会"忽明忽暗",两处一起写才是一次到位。 */
                        .${CN.STATUS_TARGET}[data-ghre-status="current"],
                        .${CN.STATUS_TARGET}[data-ghre-status="current"] * { color: var(--fgColor-success, #1a7f37) !important; font-weight: 600 !important; }
                        .${CN.DOWNLOAD_CHIP} { display: inline-block; vertical-align: middle; font-size: 12px; line-height: 18px; padding: 0 8px; margin-right: 8px; border-radius: 999px; border: 1px solid var(--borderColor-muted); color: var(--fgColor-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
                        .${CN.DOWNLOAD_CHIP}.${CN.DOWNLOAD_BADGE_CURRENT} { color: var(--fgColor-onEmphasis); background-color: var(--bgColor-success-emphasis); border-color: var(--bgColor-success-emphasis); }
                        .${CN.DOWNLOAD_CHIP}.${CN.DOWNLOAD_BADGE_NEWER} { color: var(--fgColor-accent, #4493f8); background-color: transparent; border-color: var(--fgColor-accent, #4493f8); }
                        /* 点击这个标签切换"只看历史",因此需要可点击外观与按下态 */
                        .${CN.DOWNLOAD_CHIP}[aria-pressed="true"] { box-shadow: 0 0 0 2px var(--fgColor-accent, #4493f8); }
                        .${CN.DOWNLOAD_TOAST} { border: 1px solid var(--borderColor-default); border-radius: 12px; padding: 16px 20px; background-color: var(--overlay-bgColor, var(--bgColor-default)); box-shadow: var(--shadow-floating-large); font-size: 13px; color: var(--fgColor-default); }
                        .${CN.DOWNLOAD_TOAST}[open] { position: fixed; top: 50%; left: 50%; margin: 0; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; max-width: 440px; width: 90%; }
                        .${CN.DOWNLOAD_TOAST}::backdrop { background-color: rgba(0,0,0,0.4); }
                        .${CN.DOWNLOAD_TOAST_BTN} { white-space: nowrap; }
                        .${CN.DOWNLOAD_TOAST_REMEMBER} { flex-basis: 100%; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--fgColor-muted); margin-top: 4px; }
                        @media (max-width: 768px) { .${CN.SETTINGS_PANEL} { width: 95%; padding: 16px; } .${CN.DOWNLOAD_CHIP} { max-width: 180px; } .${CN.DOWNLOAD_TOAST}[open] { width: calc(100vw - 32px); max-width: none; padding: 12px 16px; flex-direction: column; align-items: stretch; } .${CN.DOWNLOAD_TOAST_BTN} { width: 100%; } }
                        @media (pointer: coarse) { .${CN.POPUP_SETTINGS_BTN}, .${CN.POPUP_HISTORY_BTN}, .${CN.POPUP_FILTER_BTN} { min-width: 32px; min-height: 32px; } .${CN.PLATFORM_OPTION}, .${CN.KEYWORD_TOGGLE_OPTION}, .${CN.ARCH_TAG} { min-height: 32px; } }
                        @media (prefers-reduced-motion: reduce) { ${C.SELECTORS.RELEASE_NOTES_PANEL}, .${CN.SUMMARY_MARKER_ICON}, .${CN.PLATFORM_OPTION}, .${CN.KEYWORD_TOGGLE_OPTION}, .${CN.ARCH_TAG}, ${C.SELECTORS.ASSET_LIST_CONTAINER} { transition: none !important; } }
                    `;
                },
                addStyleElement(id, css) { try { const attr = 'data-ghre-style-id'; let styleElement = document.head.querySelector(`style[${attr}="${id}"]`); if (!styleElement) { styleElement = GithubReleaseEnhancer.utils.createElement('style', { [attr]: id, textContent: css }); document.head.appendChild(styleElement); } else if (styleElement.textContent !== css) { styleElement.textContent = css; } } catch (e) { console.error(`[GRNE@${location.pathname}] Error adding styles:`, e); } },
                addGlobalStyles() { this.addStyleElement('common', this.commonStylesTemplate()); },
            },
        },

        core: {
            releaseNotes: {
                initializeExpansion() {
                    const GRE = GithubReleaseEnhancer;
                    const { releaseNotesMaxHeight } = GRE.store.state;
                    const maxHeight = releaseNotesMaxHeight || GRE.config.RELEASE_NOTES_MAX_HEIGHT_DEFAULT;
                    const panels = GRE.utils.getReleaseNotesPanels().map(p => {
                        const paddingBottom = parseFloat(window.getComputedStyle?.(p)?.paddingBottom) || 0;
                        return {
                            p,
                            existing: this.getToggleButton(p),
                            isExpanded: this.isPanelExpanded(p),
                            contentHeight: p.scrollHeight - paddingBottom,
                        };
                    });
                    panels.forEach(({ p, existing, isExpanded, contentHeight }) => {
                        if (existing || isExpanded || contentHeight > maxHeight) {
                            const tb = existing || this.createToggleButton(p);
                            this.ensureToggleButtonBinding(tb);
                            if (isExpanded) this.applyPanelExpanded(p, true);
                            this.updateToggleButtonText(p, tb);
                            p.style.position = 'relative';
                        } else {
                            this.applyPanelExpanded(p, false);
                            if (p.style.position === 'relative') p.style.position = '';
                        }
                    });
                },
                getToggleButton(panel) {
                    const CN = GithubReleaseEnhancer.config.CLASS_NAMES;
                    return panel.querySelector(`.${CN.TOGGLE_BUTTON}[data-ghre-toggle="notes"]`);
                },
                isPanelExpanded(p) {
                    return p.classList.contains(GithubReleaseEnhancer.config.CLASS_NAMES.EXPANDED) || p.style.maxHeight === 'none';
                },
                applyPanelExpanded(p, on) {
                    const CN = GithubReleaseEnhancer.config.CLASS_NAMES;
                    p.classList.toggle(CN.EXPANDED, on);
                    if (on) {
                        p.style.maxHeight = 'none';
                        p.style.paddingBottom = '0';
                    } else {
                        p.style.maxHeight = '';
                        p.style.paddingBottom = '';
                    }
                },
                handleToggleClick(e) {
                    const GRE = GithubReleaseEnhancer;
                    const b = e.currentTarget;
                    const p = GRE.utils.findClosestReleaseNotesPanel(b);
                    if (!p) return;
                    const isNowExpanded = !this.isPanelExpanded(p);
                    this.applyPanelExpanded(p, isNowExpanded);
                    this.updateToggleButtonText(p, b);
                    if (isNowExpanded) {
                        GRE.notesCollapser.initForPanel(p);
                    } else {
                        GRE.notesCollapser.releasePanel(p);
                        const autoCollapsing = GRE.notesCollapser && GRE.notesCollapser.autoCollapsing;
                        const releaseContainer = autoCollapsing ? null : p.closest('div.Box');
                        if (releaseContainer) {
                            const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                            releaseContainer.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
                        }
                    }
                },
                ensureToggleButtonBinding(tb) {
                    if (!tb || tb.__ghreClickBound) return;
                    tb.addEventListener('click', this.handleToggleClick.bind(this));
                    tb.__ghreClickBound = true;
                },
                createToggleButton(panel) {
                    const GRE = GithubReleaseEnhancer;
                    const tb = GRE.utils.createElement('button', {
                        type: 'button',
                        className: GRE.config.CLASS_NAMES.TOGGLE_BUTTON,
                        'aria-expanded': 'false',
                        'data-ghre-toggle': 'notes',
                    });
                    panel.appendChild(tb);
                    return tb;
                },
                updateToggleButtonText(p, b) {
                    const GRE = GithubReleaseEnhancer;
                    const isExp = this.isPanelExpanded(p);
                    b.textContent = isExp ? GRE.utils.getText('collapseButton') : GRE.utils.getText('expandButton');
                    b.setAttribute('aria-expanded', isExp.toString());
                },
            },
            assetFilter: {
                getParsedAssets() {
                    const GRE = GithubReleaseEnhancer;

                    try {
                        const S = GRE.config.SELECTORS;
                        const allAssetElements = Array.from(document.querySelectorAll(S.ASSET_ROW));
                        const currentSignature = GRE.utils.getAssetsSignature(allAssetElements);

                        const parseConfig = GRE.utils.getParseConfig(GRE.store.state);
                        const configKey = GRE.utils.getParseConfigKey(parseConfig);
                        const fullKey = `${window.location.pathname}::${currentSignature}::${configKey}`;

                        const cached = GRE.assetCache.get(fullKey);
                        if (cached && cached.assets.length === allAssetElements.length
                            && cached.assets.every((asset, index) => asset.element === allAssetElements[index])) {
                            return cached.assets;
                        }

                        const initialParsedAssets = allAssetElements.map(assetElement => {
                            const assetLink = assetElement.querySelector(S.ASSET_DOWNLOAD_LINK);
                            let assetName;
                            if (assetLink) {
                                assetName = assetLink.textContent.trim();
                            } else {
                                assetName = (assetElement.querySelector('a')?.textContent || '').trim();
                            }

                            if (!assetName) return { element: assetElement, name: null, info: {} };

                            const assetInfo = GRE.utils.parseAssetInfo(assetName, parseConfig);
                            return { element: assetElement, name: assetName, info: assetInfo };
                        });

                        const correctedAssets = parseConfig.agnosticPlatformMode === ''
                            ? initialParsedAssets
                            : this.inferAgnosticPlatforms(initialParsedAssets);

                        if (!GRE.assetCache.has(fullKey) && GRE.assetCache.size >= 20) {
                            const oldestKey = GRE.assetCache.keys().next().value;
                            GRE.assetCache.delete(oldestKey);
                        }
                        GRE.assetCache.set(fullKey, { assets: correctedAssets });
                        return correctedAssets;

                    } catch (error) {
                         console.error(`[GRNE@${location.pathname}] Error in getParsedAssets:`, error);
                         return [];
                    }
                },
                inferAgnosticPlatforms(assets) {
                    const stats = new Map();
                    assets.forEach(asset => {
                        if (!asset.name || !asset.info.platform || asset.info.platform === 'other_os') return;
                        const groupKey = asset.info.groupKey;
                        if (!groupKey) return;
                        if (!stats.has(groupKey)) stats.set(groupKey, new Map());
                        const groupMap = stats.get(groupKey);
                        groupMap.set(asset.info.platform, (groupMap.get(asset.info.platform) || 0) + 1);
                    });
                    return assets.map(asset => {
                        if (!asset.name || asset.info.platform !== null || !asset.info.isAgnosticContainer) return asset;
                        const groupMap = asset.info.groupKey ? stats.get(asset.info.groupKey) : null;
                        if (!groupMap || groupMap.size !== 1) return asset;
                        return { ...asset, info: { ...asset.info, platform: groupMap.keys().next().value } };
                    });
                },
                preScanAssetsForAvailableFilters() {
                    const GRE = GithubReleaseEnhancer;
                    const parsedAssets = this.getParsedAssets();
                    const availableFilters = new Set();
                    const masterAvailableArchs = new Set();
                    let hasAssetsWithoutPlatform = false;

                    parsedAssets.forEach(({ name: assetName, info: assetInfo }) => {
                        if (!assetName) return;
                        if (assetInfo.isSourceCode) {
                             availableFilters.add('source');
                        } else if (assetInfo.isByKeyword) {
                            availableFilters.add('keyword');
                        } else if (assetInfo.platform) {
                            availableFilters.add(assetInfo.platform);
                        } else {
                            hasAssetsWithoutPlatform = true;
                        }
                        if (assetInfo.architecture) {
                            masterAvailableArchs.add(assetInfo.architecture);
                        }
                        if (assetInfo.language) availableFilters.add('language');
                        if (assetInfo.resolution) availableFilters.add('resolution');
                    });
                    if (hasAssetsWithoutPlatform) {
                        availableFilters.add('other_os');
                    }
                    GRE.store.setState({ availableFilters, masterAvailableArchs });
                },
                updateAvailabilityMarkers(state) {
                    const GRE = GithubReleaseEnhancer;
                    const optionsContainer = state.filterUIInstance?.querySelector(`.${GRE.config.CLASS_NAMES.PLATFORM_OPTIONS_GRID}`);
                    if (!optionsContainer) return;
                    optionsContainer.querySelectorAll(`[data-platform-id], [data-filter-type]`).forEach(el => {
                        const id = el.dataset.platformId || el.dataset.filterType;
                        const isAvailable = state.availableFilters.has(id);
                        el.setAttribute('data-available', isAvailable.toString());
                        let dot = el.querySelector(`.${GRE.config.CLASS_NAMES.AVAILABILITY_DOT}`);
                        if (!dot) {
                            dot = GRE.utils.createElement('span', { className: GRE.config.CLASS_NAMES.AVAILABILITY_DOT });
                            el.appendChild(dot);
                        }
                        dot.setAttribute('data-available', isAvailable.toString());
                        dot.title = isAvailable ? (state.isChinese ? "可用" : "Available") : (state.isChinese ? "不可用" : "Unavailable");
                    });
                },
                initialize() {
                    const GRE = GithubReleaseEnhancer;
                    const S = GRE.config.SELECTORS;

                    const assetList = document.querySelector(S.ASSET_LIST_CONTAINER);
                    if (assetList || document.querySelector(S.ASSETS_SUMMARY)) {
                       if (assetList) {
                           assetList.classList.add(GRE.config.CLASS_NAMES.ASSET_LIST_LOADING);
                       }
                       this.handleAssetLoad();
                    } else {
                        const o = new MutationObserver((_, obs) => {
                            if (document.querySelector(`${S.ASSET_LIST_CONTAINER}, ${S.ASSETS_SUMMARY}`)) {
                                this.handleAssetLoad();
                                obs.disconnect();
                            }
                        });
                        o.observe(document.body, { childList: true, subtree: true });
                        GRE._scope?.add(() => o.disconnect());
                    }
                },
                handleAssetLoad() {
                    const GRE = GithubReleaseEnhancer;
                    this.ensureUIVisible();
                    const prefix = `${window.location.pathname}::`;
                    for (const key of Array.from(GRE.assetCache.keys())) {
                        if (key.startsWith(prefix)) GRE.assetCache.delete(key);
                    }
                    this.preScanAssetsForAvailableFilters();
                    if (!GRE.store.state.filtersUserTouched) GRE.actions.initializeFilterStates();
                },
                getCurrentFilters(state = GithubReleaseEnhancer.store.state) {
                    const filters = {
                        selectedPlatforms: new Set(state.selectedPlatforms),
                        selectedArchs: new Set(state.selectedArchs),
                    };
                    GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.forEach(({ stateKey }) => {
                        filters[stateKey] = state[stateKey];
                    });
                    return filters;
                },
                ensureUIVisible() {
                    const GRE = GithubReleaseEnhancer;
                    if (GRE.store.state.isMainReleasesPage) return;
                    if (!GRE.store.state.filterUIInstance || !document.body.contains(GRE.store.state.filterUIInstance)) {
                        GRE.store.setState({ filterUIInstance: this.createUI() });
                    }
                },
                summaryCaptureListener: function(event) {
                    const GRE = GithubReleaseEnhancer;
                    if (event.target.closest(`.${GRE.config.CLASS_NAMES.FILTER_CONTAINER}`)) {
                        event.preventDefault();
                    }
                },
                closePopup() {
                    const GRE = GithubReleaseEnhancer;
                    if (!GRE.store.state.isDropdownOpen) return;
                    const wrapper = GRE.store.state.filterUIInstance;
                    if (wrapper) {
                        wrapper.classList.remove(GRE.config.CLASS_NAMES.PLATFORM_OPTIONS_OPEN);
                        const filterButton = wrapper.querySelector(`.${GRE.config.CLASS_NAMES.FILTER_BUTTON}`);
                        if (filterButton) {
                             filterButton.setAttribute('aria-expanded', 'false');
                              if (!document.querySelector('dialog[open]')) filterButton.focus({ preventScroll: true });
                        }
                    }
                    GRE.store.setState({ isDropdownOpen: false });
                },
                handleGlobalClick(event) {
                    const GRE = GithubReleaseEnhancer;
                    if (GRE.store.state.isDropdownOpen && GRE.store.state.filterUIInstance && !GRE.store.state.filterUIInstance.contains(event.target)) {
                        this.closePopup();
                    }
                },
                createUI() {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN, SELECTORS: S } = GRE.config;
                    const { icons } = GRE;
                    const { createElement } = GRE.utils;
                    try {
                        let assetsSummary = document.querySelector(S.ASSETS_SUMMARY);
                        if (!assetsSummary) return null;
                        const newMarkerSvgSpan = createElement('span', { className: CN.SUMMARY_MARKER_ICON });
                        newMarkerSvgSpan.innerHTML = icons.disclosure_triangle_right_svg;
                        assetsSummary.insertBefore(newMarkerSvgSpan, assetsSummary.firstChild);
                        const filterInteractionWrapper = createElement('div', { className: CN.FILTER_CONTAINER, style: { marginLeft: 'auto', display: 'inline-flex' } });
                        filterInteractionWrapper.appendChild(this.createFilterButton());
                        filterInteractionWrapper.appendChild(this.createPlatformOptions());
                        assetsSummary.appendChild(filterInteractionWrapper);
                        let hiddenCounterElement = assetsSummary.querySelector(`.${CN.HIDDEN_ASSET_COUNTER}`);
                        if (!hiddenCounterElement) {
                            hiddenCounterElement = createElement('span', { className: `Counter ml-1 ${CN.HIDDEN_ASSET_COUNTER}`, title: GRE.utils.getText('hiddenAssetCountTitle'), style: { display: 'none' } });
                            assetsSummary.insertBefore(hiddenCounterElement, filterInteractionWrapper);
                        }
                        assetsSummary.removeEventListener('click', GRE.core.assetFilter.summaryCaptureListener, true);
                        assetsSummary.addEventListener('click', GRE.core.assetFilter.summaryCaptureListener, true);
                        return filterInteractionWrapper;
                    } catch (e) { console.error(`[GRNE@${location.pathname}] Error creating filter UI:`, e); return null; }
                },
                createHistoryView() {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { createElement } = GRE.utils;
                    const view = createElement('div', { className: CN.HISTORY_VIEW });
                    view.appendChild(createElement('div', { className: CN.HISTORY_LIST }));
                    const actionsContainer = createElement('div', { className: 'ghre-action-buttons-container' });
                    const clearBtn = createElement('button', {
                        textContent: GRE.utils.getText('deselectAllLabel'),
                        className: `btn btn-sm ${CN.ACTION_BUTTON} ghre-history-clear-btn`,
                    });
                    const restoreBtn = createElement('button', {
                        textContent: GRE.utils.getText('restoreLabel'),
                        className: `btn btn-sm btn-primary ${CN.ACTION_BUTTON} ghre-history-restore-btn`,
                        style: { display: 'none', width: '100%' },
                    });
                    clearBtn.addEventListener('click', () => GRE.actions.clearAllFromHistoryView());
                    restoreBtn.addEventListener('click', () => GRE.actions.restoreHistoryFolding());
                    actionsContainer.appendChild(clearBtn);
                    actionsContainer.appendChild(restoreBtn);
                    view.appendChild(actionsContainer);
                    return view;
                },
                refreshHistoryView(state = GithubReleaseEnhancer.store.state) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { createElement } = GRE.utils;
                    const container = state.filterUIInstance;
                    if (!container) return;
                    const list = container.querySelector(`.${CN.HISTORY_LIST}`);
                    if (!list || typeof list.appendChild !== 'function') return;
                    list.textContent = '';
                    const downloads = GRE.downloads;
                    const repoHist = downloads ? downloads.getCurrentRepoContext().repoHist : null;
                    const entries = repoHist && Array.isArray(repoHist.entries) ? repoHist.entries : [];
                    if (entries.length === 0) {
                        list.appendChild(createElement('div', { className: CN.HISTORY_EMPTY, textContent: GRE.utils.getText('historyEmptyLabel') }));
                        return;
                    }
                    const isCurrentEntry = (entry) => repoHist.currentTag === entry.tag
                        && (!repoHist.currentAsset || repoHist.currentAsset === entry.asset);
                    const currentEntry = entries.find(isCurrentEntry) || null;
                    const ordered = currentEntry
                        ? [currentEntry].concat(entries.filter(e => e !== currentEntry))
                        : entries;
                    ordered.slice(0, GRE.config.HISTORY_PANEL_MAX_ROWS).forEach(entry => {
                        const row = createElement('div', { className: CN.HISTORY_ROW });
                        const main = createElement('div', { className: CN.HISTORY_ROW_MAIN });
                        main.appendChild(createElement('span', { className: CN.HISTORY_TAG, textContent: entry.tag }));
                        main.appendChild(createElement('span', { className: CN.HISTORY_ASSET, textContent: entry.asset, title: entry.asset }));
                        row.appendChild(main);
                        const meta = createElement('div', { className: CN.HISTORY_META });
                        meta.appendChild(createElement('span', { className: CN.HISTORY_TIME, textContent: downloads.formatDownloadTime(entry.ts) }));
                        if (isCurrentEntry(entry)) {
                            meta.appendChild(createElement('span', { className: CN.HISTORY_CURRENT, textContent: GRE.utils.getText('historyCurrentBadge') }));
                        }
                        row.appendChild(meta);
                        list.appendChild(row);
                    });
                },
                createFilterButton() {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { icons } = GRE;
                    const btn = GRE.utils.createElement('button', {
                        type: 'button', className: `btn btn-sm ${CN.FILTER_BUTTON}`,
                        style: { paddingLeft: '0.75rem', paddingRight: '0.75rem', marginRight: '0px', display: 'inline-flex', alignItems: 'center' },
                        'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'ghre-filter-popover',
                    });

                    const iconSpan = GRE.utils.createElement('span', { className: CN.FILTER_BUTTON_ICON });
                    iconSpan.innerHTML = icons.filter;
                    btn.appendChild(iconSpan);

                    const textSpan = GRE.utils.createElement('span', { className: CN.FILTER_BUTTON_TEXT, textContent: GRE.utils.getText('filterButton') });
                    btn.appendChild(textSpan);

                    const counterSpan = GRE.utils.createElement('span', { className: 'Counter ml-2', textContent: '0', title: GRE.utils.getText('activeFilterCountTitle') });
                    counterSpan.dataset.ghreFilterCounter = "true";
                    btn.appendChild(counterSpan);

                    btn.addEventListener('click', (event) => {
                        event.stopPropagation();
                        GRE.actions.toggleDropdown();
                    });
                    return btn;
                },
                updateFilterCounter(state, availableArchs = null) {
                    if (!state.filterUIInstance) return;
                    const counterElement = state.filterUIInstance.querySelector(GithubReleaseEnhancer.config.SELECTORS.FILTER_COUNTER);
                    if (counterElement) {
                        let count = 0;
                        state.selectedPlatforms.forEach(p => {
                            if(state.availableFilters.has(p)) count++;
                        });
                        const availableArchsNow = availableArchs || this.getAvailableArchsForPlatforms(state.selectedPlatforms);
                        state.selectedArchs.forEach(a => {
                            if (availableArchsNow.has(a)) count++;
                        });
                        GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.forEach(({ id, stateKey }) => {
                            if (state[stateKey] && state.availableFilters.has(id)) count++;
                        });
                        counterElement.textContent = count;
                    }
                },
                updateHiddenAssetsCounter(hiddenCount = 0) {
                    const counterEl = document.querySelector(`.${GithubReleaseEnhancer.config.CLASS_NAMES.HIDDEN_ASSET_COUNTER}`);
                    if (counterEl) {
                        if (hiddenCount > 0) {
                            counterEl.textContent = `(${hiddenCount} ${GithubReleaseEnhancer.store.state.isChinese ? '隐藏' : 'hidden'})`;
                            counterEl.style.display = '';
                        } else {
                            counterEl.style.display = 'none';
                        }
                    }
                },
                getHistoryOnlyMatchCount(parsedAssets = this.getParsedAssets()) {
                    return this.getHistoryMatchedElements(parsedAssets).size;
                },
                updateFilterPanelChrome(state = GithubReleaseEnhancer.store.state, matchCount = null) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const container = state.filterUIInstance;
                    if (!container) return;
                    const count = matchCount === null ? this.getHistoryOnlyMatchCount() : matchCount;
                    const active = !!state.historyOnlyActive && count > 0;
                    const downloads = GRE.downloads;
                    const repoHist = downloads ? downloads.getCurrentRepoContext().repoHist : null;
                    const hasRecords = !!(repoHist && Array.isArray(repoHist.entries) && repoHist.entries.length > 0);

                    const filterBtn = container.querySelector(`.${CN.FILTER_BUTTON}`);
                    if (filterBtn) {
                        const iconSpan = filterBtn.querySelector(`.${CN.FILTER_BUTTON_ICON}`);
                        if (iconSpan) iconSpan.innerHTML = active ? GRE.icons.history : GRE.icons.filter;
                        const textSpan = filterBtn.querySelector(`.${CN.FILTER_BUTTON_TEXT}`);
                        if (textSpan) textSpan.textContent = GRE.utils.getText(active ? 'historyPanelTitle' : 'filterButton');
                        const counterEl = filterBtn.querySelector(GRE.config.SELECTORS.FILTER_COUNTER);
                        if (counterEl) counterEl.style.display = active ? 'none' : '';
                    }

                    const historyViewShown = !!(state.historyViewActive || active);

                    const titleEl = container.querySelector(`.${CN.OPTIONS_TITLE}`);
                    if (titleEl) titleEl.textContent = GRE.utils.getText(historyViewShown ? 'historyPanelTitle' : 'platformFilterTitle');

                    const historyBtn = container.querySelector(`.${CN.POPUP_HISTORY_BTN}`);
                    if (historyBtn) historyBtn.style.display = hasRecords && !historyViewShown ? '' : 'none';
                    const filterBackBtn = container.querySelector(`.${CN.POPUP_FILTER_BTN}`);
                    if (filterBackBtn) filterBackBtn.style.display = historyViewShown ? '' : 'none';

                    const foldingChanged = !state.historyOnlyActive
                        && (!!state.historyOnlyUserToggled || (!!state.autoHistoryOnly && count > 0));
                    const clearBtn = container.querySelector('.ghre-history-clear-btn');
                    const restoreBtn = container.querySelector('.ghre-history-restore-btn');
                    if (clearBtn) clearBtn.style.display = foldingChanged ? 'none' : '';
                    if (restoreBtn) restoreBtn.style.display = foldingChanged ? '' : 'none';

                    const opts = container.querySelector(`.${CN.PLATFORM_OPTIONS}`);
                    if (opts) opts.classList.toggle(CN.HISTORY_VIEW_OPEN, historyViewShown);
                },
                applyHistoryOnlyChipState(state = GithubReleaseEnhancer.store.state, matchCount = null) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const chip = document.querySelector(`.${CN.DOWNLOAD_CHIP}`);
                    if (!chip) return;
                    const baseText = chip.dataset.grneChipText || '';
                    const baseTip = chip.dataset.grneChipTip || '';
                    const count = matchCount === null ? this.getHistoryOnlyMatchCount() : matchCount;
                    const clickable = count > 0;
                    const active = clickable && !!state.historyOnlyActive;

                    chip.style.cursor = clickable ? 'pointer' : 'default';
                    chip.tabIndex = clickable ? 0 : -1;
                    if (clickable) {
                        chip.setAttribute('role', 'button');
                    } else {
                        chip.removeAttribute('role');
                    }
                    chip.setAttribute('aria-pressed', active ? 'true' : 'false');

                    chip.textContent = baseText;

                    const tipParts = [];
                    if (clickable) tipParts.push(GRE.utils.getText(active ? 'historyOnlyActiveChipTitle' : 'historyOnlyChipTitle'));
                    if (baseTip) tipParts.push(baseTip);
                    chip.title = tipParts.join(' · ');
                },
                resetHistoryOnlyOverride() {
                    GithubReleaseEnhancer.store.setState({ historyOnlyUserToggled: false, historyOnlyActive: false });
                },
                _updateOptionVisuals(element, isSelected, isAvailable) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { icons } = GRE;
                    element.setAttribute('data-available', isAvailable.toString());
                    element.setAttribute('aria-disabled', (!isAvailable).toString());
                    element.tabIndex = isAvailable ? 0 : -1;
                    const shouldBeSelected = isAvailable ? isSelected : false;
                    element.classList.toggle(CN.SELECTED, shouldBeSelected);
                    element.setAttribute('aria-checked', shouldBeSelected.toString());
                    const iconSpan = element.querySelector('span:first-child');
                    if (iconSpan) {
                        iconSpan.innerHTML = shouldBeSelected ? icons.checkbox_checked : icons.checkbox_unchecked;
                    }
                },
                createSpecificFilterToggle(type, initialLabel) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { createElement } = GRE.utils;
                    const el = createElement('div', { className: CN.KEYWORD_TOGGLE_OPTION, role: 'checkbox', dataset: { filterType: type }, tabindex: '-1' });
                    el.appendChild(createElement('span'));
                    el.appendChild(createElement('span', { textContent: initialLabel }));
                    this.updateSpecificFilterVisualState(type, GRE.store.state[findSupplementaryFilter(type).stateKey], el);
                    return el;
                },
                updateSpecificFilterVisualState(type, isActive, elementOrContainer) {
                    if (!elementOrContainer) return;
                    const GRE = GithubReleaseEnhancer;
                    const selector = `[data-filter-type="${type}"]`;
                    const el = elementOrContainer.matches?.(selector) ? elementOrContainer : elementOrContainer.querySelector?.(selector);
                    if (el) this._updateOptionVisuals(el, isActive, GRE.store.state.availableFilters.has(type));
                },
                createPlatformOptions() {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { createElement } = GRE.utils;
                    const state = GRE.store.state;
                    const optsCont = createElement('div', {
                        id: 'ghre-filter-popover', className: `${CN.PLATFORM_OPTIONS}`,
                        role: 'dialog', 'aria-labelledby': 'ghre-filter-title',
                    });

                    const innerCont = createElement('div', { className: CN.PLATFORM_OPTIONS_INNER });

                    const header = createElement('div', { className: CN.POPUP_HEADER });
                    const title = createElement('div', { id: 'ghre-filter-title', className: CN.OPTIONS_TITLE, style: { padding: 0, gridColumn: 'auto' }, textContent: GRE.utils.getText('platformFilterTitle') });
                    const settingsBtn = createElement('button', {
                        type: 'button', className: CN.POPUP_SETTINGS_BTN,
                        title: GRE.utils.getText('settingsMenuName'), 'aria-label': GRE.utils.getText('settingsMenuName'),
                    });
                    settingsBtn.innerHTML = GRE.icons.gear;

                    settingsBtn.addEventListener('click', () => {
                        this.closePopup();
                        GRE.settings.showSettingsPanel();
                    });
                    const historyBtn = createElement('button', {
                        type: 'button', className: CN.POPUP_HISTORY_BTN,
                        title: GRE.utils.getText('historyPanelIconTitle'), 'aria-label': GRE.utils.getText('historyPanelIconTitle'),
                        style: { display: 'none' },
                    });
                    historyBtn.innerHTML = GRE.icons.history.replace(/\s*mr-2/, '');
                    historyBtn.addEventListener('click', () => GRE.actions.openHistoryView());
                    const filterBackBtn = createElement('button', {
                        type: 'button', className: CN.POPUP_FILTER_BTN,
                        title: GRE.utils.getText('filterButton'), 'aria-label': GRE.utils.getText('filterButton'),
                        style: { display: 'none' },
                    });
                    filterBackBtn.innerHTML = GRE.icons.filter.replace(/\s*mr-2/, '');
                    filterBackBtn.addEventListener('click', () => GRE.actions.exitHistoryView());
                    const headerActions = createElement('div', { className: CN.POPUP_HEADER_ACTIONS });
                    headerActions.appendChild(historyBtn);
                    headerActions.appendChild(filterBackBtn);
                    headerActions.appendChild(settingsBtn);
                    header.appendChild(title);
                    header.appendChild(headerActions);
                    innerCont.appendChild(header);

                    const gridCont = createElement('div', { className: CN.PLATFORM_OPTIONS_GRID });
                    GRE.config.PLATFORMS.forEach(p => gridCont.appendChild(this.createPlatformOptionElement(p)));
                    gridCont.appendChild(createElement('div'));

                    gridCont.appendChild(this.createArchTagContainer());

                    gridCont.appendChild(createElement('div', { className: CN.OPTIONS_SEPARATOR }));
                    gridCont.appendChild(createElement('div', { className: CN.OPTIONS_TITLE, textContent: GRE.utils.getText('supplementaryFilterTitle') }));

                    gridCont.appendChild(this.createSpecificFilterToggle('language', `${GRE.utils.getText('langLabel')} (${GRE.config.LANGUAGES[state.currentUserLanguage]?.name || state.currentUserLanguage})`));
                    const resText = state.currentUserResolutionCategory === 'hd' ? 'HD' : (GRE.config.RESOLUTIONS['sd']?.name || 'SD');
                    gridCont.appendChild(this.createSpecificFilterToggle('resolution', `${GRE.utils.getText('resLabel')} (${resText})`));

                    gridCont.appendChild(this.createSpecificFilterToggle('source', GRE.utils.getText('sourceCodeLabel')));
                    gridCont.appendChild(this.createSpecificFilterToggle('keyword', GRE.utils.getText('keywordLabel')));

                    const actionsContainer = createElement('div', { className: 'ghre-action-buttons-container' });
                    const selectAllBtn = createElement('button', { textContent: GRE.utils.getText('selectAllLabel'), className: `btn btn-sm ${CN.ACTION_BUTTON} ghre-select-all-btn` });
                    const deselectAllBtn = createElement('button', { textContent: GRE.utils.getText('deselectAllLabel'), className: `btn btn-sm ${CN.ACTION_BUTTON} ghre-deselect-all-btn` });
                    const restoreBtn = createElement('button', {
                        textContent: GRE.utils.getText('restoreLabel'),
                        className: `btn btn-sm btn-primary ${CN.ACTION_BUTTON} ghre-restore-btn`,
                        style: { display: 'none', width: '100%' }
                    });

                    selectAllBtn.addEventListener('click', () => GithubReleaseEnhancer.actions.updateAndSaveAllFilters(true));
                    deselectAllBtn.addEventListener('click', () => GithubReleaseEnhancer.actions.updateAndSaveAllFilters(false));
                    restoreBtn.addEventListener('click', () => GithubReleaseEnhancer.actions.restoreInitialFilters());

                    actionsContainer.appendChild(selectAllBtn);
                    actionsContainer.appendChild(deselectAllBtn);
                    actionsContainer.appendChild(restoreBtn);
                    gridCont.appendChild(actionsContainer);
                    innerCont.appendChild(gridCont);
                    innerCont.appendChild(this.createHistoryView());
                    optsCont.appendChild(innerCont);
                                        optsCont.addEventListener('click', (e) => {
                        const interactiveTarget = e.target.closest(`.${CN.PLATFORM_OPTION}, .${CN.KEYWORD_TOGGLE_OPTION}, .${CN.ARCH_TAG}`);
                        if (interactiveTarget) {
                            e.stopPropagation();
                            this.handleMenuClick(interactiveTarget);
                        } else if (!e.target.closest(`.${CN.ACTION_BUTTON}, .${CN.POPUP_SETTINGS_BTN}, .${CN.POPUP_HISTORY_BTN}, .${CN.POPUP_FILTER_BTN}`)) {
                            e.stopPropagation();
                        }
                    });

                    optsCont.addEventListener('keydown', (e) => {
                        const items = Array.from(
                            optsCont.querySelectorAll(GithubReleaseEnhancer.config.SELECTORS.FIRST_FOCUSABLE_OPTION)
                        ).filter(el => el.getClientRects().length > 0);
                        if (items.length === 0) return;

                        const currentIndex = items.indexOf(document.activeElement);
                        let nextIndex = -1;
                        if (e.key === 'ArrowDown') {
                            nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
                        } else if (e.key === 'ArrowUp') {
                            nextIndex = currentIndex < 0 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length;
                        } else if (e.key === 'Home') {
                            nextIndex = 0;
                        } else if (e.key === 'End') {
                            nextIndex = items.length - 1;
                        } else if (e.key === 'Enter' || e.key === ' ') {
                            if (currentIndex >= 0) {
                                e.preventDefault();
                                items[currentIndex].click();
                            }
                            return;
                        } else {
                            return;
                        }

                        e.preventDefault();
                        items[nextIndex].focus({ preventScroll: true });
                    });

                    return optsCont;
                },
                createArchTagContainer() {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN, ARCH_TAGS_CONFIG } = GRE.config;
                    const { createElement } = GRE.utils;
                    const container = createElement('div', { className: CN.ARCH_TAG_CONTAINER });
                    ARCH_TAGS_CONFIG.forEach(arch => {
                        const tagEl = createElement('button', {
                            type: 'button', className: CN.ARCH_TAG, role: 'checkbox',
                            tabindex: '-1', 'aria-checked': 'false',
                            textContent: arch.name, dataset: { archId: arch.id }
                        });
                        container.appendChild(tagEl);
                    });
                    return container;
                },
                updateActionButtons(state) {
                    const container = state.filterUIInstance;
                    if (!container) return;

                    const actionButtonsContainer = container.querySelector('.ghre-action-buttons-container');
                    if (!actionButtonsContainer) return;

                    const selectAllBtn = actionButtonsContainer.querySelector('.ghre-select-all-btn');
                    const deselectAllBtn = actionButtonsContainer.querySelector('.ghre-deselect-all-btn');
                    const restoreBtn = actionButtonsContainer.querySelector('.ghre-restore-btn');

                    if (selectAllBtn && deselectAllBtn && restoreBtn) {
                        const isDifferentFromInitial = !shallowEqual(this.getCurrentFilters(state), state.initialFilterState);

                        selectAllBtn.style.display = isDifferentFromInitial ? 'none' : '';
                        deselectAllBtn.style.display = isDifferentFromInitial ? 'none' : '';
                        restoreBtn.style.display = isDifferentFromInitial ? '' : 'none';
                    }
                },
                handleMenuClick(target) {
                    const GRE = GithubReleaseEnhancer;
                    if (target.getAttribute?.('data-available') === 'false') return;
                    const { platformId, filterType, archId } = target.dataset;
                    GRE.actions.exitHistoryOnlyForFiltering();

                    if (platformId) {
                        GRE.actions.togglePlatform(platformId);
                    } else if (filterType) {
                        GRE.actions.toggleSupplementaryFilter(filterType);
                    } else if (archId) {
                        GRE.actions.toggleArch(archId);
                    }
                },
                createPlatformOptionElement(platform) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const { createElement } = GRE.utils;
                    const el = createElement('div', {
                        className: CN.PLATFORM_OPTION, role: 'checkbox',
                        dataset: { platformId: platform.id }, tabindex: '-1'
                    });
                    el.appendChild(createElement('span'));
                    el.appendChild(createElement('span', { textContent: platform.name }));
                    this.updatePlatformOptionVisualState(el, platform.id, GRE.store.state.selectedPlatforms.has(platform.id));
                    return el;
                },
                 updatePlatformOptionVisualState(el, pId, isSel) {
                    const isAvailable = GithubReleaseEnhancer.store.state.availableFilters.has(pId);
                    this._updateOptionVisuals(el, isSel, isAvailable);
                },
                updateAllPlatformOptionsVisualState(state) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN } = GRE.config;
                    const container = state.filterUIInstance;
                    if (!container) return;

                    const platformOptions = container.querySelectorAll?.(`.${CN.PLATFORM_OPTION}[data-platform-id]`) || [];
                    platformOptions.forEach(opt => {
                        const id = opt.dataset.platformId;
                        this.updatePlatformOptionVisualState(opt, id, state.selectedPlatforms.has(id));
                    });
                },
                getAvailableArchsForPlatforms(platforms, parsedAssets = this.getParsedAssets()) {
                    const assetsToConsider = platforms.size > 0
                        ? parsedAssets.filter(asset => asset.info.platform && platforms.has(asset.info.platform))
                        : parsedAssets;
                    const archs = new Set();
                    assetsToConsider.forEach(asset => {
                        if (asset.info.architecture) archs.add(asset.info.architecture);
                    });
                    return archs;
                },
                updateAllArchTagsVisualState(state, availableArchs = null) {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN, ARCH_TAGS_CONFIG } = GRE.config;
                    const container = state.filterUIInstance;
                    if (!container) return;

                    const availableArchsNow = availableArchs || this.getAvailableArchsForPlatforms(state.selectedPlatforms);

                    ARCH_TAGS_CONFIG.forEach(arch => {
                        const tagEl = container.querySelector(`.${CN.ARCH_TAG}[data-arch-id="${arch.id}"]`);
                        if (tagEl) {
                            this._updateOptionVisuals(tagEl, state.selectedArchs.has(arch.id), availableArchsNow.has(arch.id));
                        }
                    });

                },
                rules: {
                    platform(assetInfo, state) {
                        const { selectedPlatforms } = state;
                        if (selectedPlatforms.size === 0) return true;
                        if (assetInfo.platform) return selectedPlatforms.has(assetInfo.platform);
                        if (assetInfo.isAgnosticContainer) return true;
                        return selectedPlatforms.has('other_os');
                    },
                    arch(assetInfo, state) {
                        const { selectedArchs } = state;
                        if (selectedArchs.size === 0) return true;
                        if (assetInfo.architecture === null) return true;
                        return selectedArchs.has(assetInfo.architecture);
                    },
                    language(assetInfo, state, context) {
                        if (!state.filterMatchLanguage) return true;
                        if (!context?.hasInfo.language || !context.hasMatch.language) return true;
                        if (assetInfo.language === null) return false;
                        return assetInfo.language === state.currentUserLanguage;
                    },
                    resolution(assetInfo, state, context) {
                        if (!state.filterMatchResolution) return true;
                        if (!context?.hasInfo.resolution || !context.hasMatch.resolution) return true;
                        if (assetInfo.resolution === null) return false;
                        return assetInfo.resolution === state.currentUserResolutionCategory;
                    },
                },
                getAssetVersionSignature(name) {
                    if (!name) return '';
                    return String(name)
                        .toLowerCase()
                        .replace(/(?:^|[^a-z0-9])(?:v\d+(?:[._]\d+)*|\d+(?:[._]\d+)+|\d+(?=-(?:win(?:32|64|dows)?|linux(?:64)?|mac(?:os)?|osx|x86_64|x64|x86|armv[567]|armhf|arm(?:64)?|aarch64|amd64|i386|i686|riscv64|powerpc|ppc64le|mips(?:64)?|mipsle|s390x|loong64|universal)\b))(?:[._-]?(?:alpha|beta|rc|pre|preview|dev|snapshot|test|final|stable|release)\d*(?:[._-]?\d+)*)?(?![a-z0-9])/g, ' ')
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '');
                },
                getHistoryMatchedElements(parsedAssets = this.getParsedAssets()) {
                    const GRE = GithubReleaseEnhancer;
                    const matched = new Set();
                    const downloads = GRE.downloads;
                    if (!downloads) return matched;
                    const { repoHist } = downloads.getCurrentRepoContext();
                    if (!repoHist) return matched;

                    const collectBy = (names) => {
                        const targets = new Set();
                        names.forEach(n => { const s = this.getAssetVersionSignature(n); if (s) targets.add(s); });
                        if (targets.size === 0) return;
                        parsedAssets.forEach(asset => {
                            const sig = this.getAssetVersionSignature(asset.name);
                            if (sig && targets.has(sig)) matched.add(asset.element);
                        });
                    };

                    if (repoHist.currentAsset) {
                        collectBy([repoHist.currentAsset]);
                        if (matched.size > 0) return matched;
                    }
                    collectBy((Array.isArray(repoHist.entries) ? repoHist.entries : []).map(e => e && e.asset));
                    return matched;
                },
                filterAssets(state, precomputedMatches = null) {
                    const GRE = GithubReleaseEnhancer;
                    if (state.isMainReleasesPage) return;

                    const parsedAssets = this.getParsedAssets();
                    if (parsedAssets.length === 0) {
                        document.querySelectorAll(GRE.config.SELECTORS.ASSET_ROW)
                            .forEach(el => el.classList.remove(GRE.config.CLASS_NAMES.HIDDEN_ASSET));
                        document.querySelector(GRE.config.SELECTORS.ASSET_LIST_CONTAINER)
                            ?.classList.remove(GRE.config.CLASS_NAMES.ASSET_LIST_LOADING);
                        this.updateHiddenAssetsCounter(0);
                        this.applyHistoryOnlyChipState(state, 0);
                        this.updateFilterPanelChrome(state, 0);
                        return;
                    }

                    const hasActiveFilters = state.selectedPlatforms.size > 0 || state.selectedArchs.size > 0;
                    const shouldRunBestMatch = state.enableBestMatch && hasActiveFilters;

                    const noActiveFilters = !hasActiveFilters
                        && !state.filterMatchLanguage && !state.filterMatchResolution
                        && !state.hideSourceCode && !state.hideByKeyword;

                    const historyMatched = precomputedMatches || this.getHistoryMatchedElements(parsedAssets);
                    const useHistoryOnly = !!(state.historyOnlyActive && historyMatched.size > 0);

                    const hasMeaningfulPlatformInfo = !noActiveFilters
                        && parsedAssets.some(p => p.info.platform && p.info.platform !== 'other_os');
                    const platformScanResults = noActiveFilters ? null : parsedAssets.reduce((acc, { info }) => {
                        const platformKey = info.platform || 'unknown';
                        if (!acc[platformKey]) {
                            acc[platformKey] = { hasInfo: { language: false, resolution: false }, hasMatch: { language: false, resolution: false } };
                        }
                        if (info.language) {
                            acc[platformKey].hasInfo.language = true;
                            if (info.language === state.currentUserLanguage) acc[platformKey].hasMatch.language = true;
                        }
                        if (info.resolution) {
                            acc[platformKey].hasInfo.resolution = true;
                            if (info.resolution === state.currentUserResolutionCategory) acc[platformKey].hasMatch.resolution = true;
                        }
                        return acc;
                    }, {});

                    let hiddenCount = 0;
                    const domUpdateTasks = [];
                    const bestMatchCandidates = new Map();

                    parsedAssets.forEach((asset, index) => {
                        const { element: assetElement, name: assetName, info: assetInfo } = asset;

                        if (useHistoryOnly) {
                            const show = historyMatched.has(assetElement);
                            domUpdateTasks.push({ element: assetElement, show });
                            if (!show) hiddenCount++;
                            return;
                        }

                        if (!assetName) {
                            domUpdateTasks.push({ element: assetElement, show: true });
                            return;
                        }

                        let passesBasicFilters;

                        if (noActiveFilters) {
                            passesBasicFilters = true;
                        } else if (assetInfo.isSourceCode) {
                            passesBasicFilters = !state.hideSourceCode;
                        } else {
                            let keywordAllowed = true;
                            if (assetInfo.isByKeyword) {
                                keywordAllowed = !state.hideByKeyword;
                            }

                            const context = platformScanResults[assetInfo.platform || 'unknown'];
                            let passesPlatformAndArch;

                            if (hasMeaningfulPlatformInfo) {
                                passesPlatformAndArch = this.rules.platform(assetInfo, state) && this.rules.arch(assetInfo, state);
                            } else {
                                passesPlatformAndArch = this.rules.arch(assetInfo, state);
                            }

                            const passesSupplementary = this.rules.language(assetInfo, state, context) &&
                                                        this.rules.resolution(assetInfo, state, context);

                            passesBasicFilters = keywordAllowed && passesPlatformAndArch && passesSupplementary;
                        }

                        if (shouldRunBestMatch && passesBasicFilters && !assetInfo.isSourceCode) {
                            const groupKey = assetInfo.groupKey;
                            if (groupKey) {
                                if (!bestMatchCandidates.has(groupKey)) {
                                    bestMatchCandidates.set(groupKey, []);
                                }
                                bestMatchCandidates.get(groupKey).push({ index: index, info: assetInfo });
                            }
                        }

                        domUpdateTasks.push({ element: assetElement, show: passesBasicFilters });
                        if (!passesBasicFilters) hiddenCount++;
                    });

                    if (shouldRunBestMatch) {
                        bestMatchCandidates.forEach(candidates => {
                            if (candidates.length <= 1) return;
                            candidates.forEach(candidate => { candidate.score = GRE.utils.getBestMatchScore(candidate.info, state); });
                            const maxScore = Math.max(...candidates.map(c => c.score));
                            if (maxScore >= 1) {
                                candidates.forEach(candidate => {
                                    if (candidate.score < maxScore) {
                                        const task = domUpdateTasks[candidate.index];
                                        if (task.show) {
                                            task.show = false;
                                            hiddenCount++;
                                        }
                                    }
                                });
                            }
                        });
                    }

                    const assetList = document.querySelector(GRE.config.SELECTORS.ASSET_LIST_CONTAINER);
                    requestAnimationFrame(() => {
                        domUpdateTasks.forEach(task => {
                            task.element.classList.toggle(GRE.config.CLASS_NAMES.HIDDEN_ASSET, !task.show);
                        });
                        if (assetList) {
                            assetList.classList.remove(GRE.config.CLASS_NAMES.ASSET_LIST_LOADING);
                        }
                    });
                    this.updateHiddenAssetsCounter(hiddenCount);
                    this.applyHistoryOnlyChipState(state, historyMatched.size);
                    this.updateFilterPanelChrome(state, historyMatched.size);
                }
            }
        },

        page: {
            collectSelectorProblems() {
                const GRE = GithubReleaseEnhancer;
                const S = GRE.config.SELECTORS;
                const problems = [];
                const count = (sel) => { try { return document.querySelectorAll(sel).length; } catch (e) { return 0; } };
                if (count(S.MAIN_CONTENT) === 0) return problems;
                if (GRE.store.state.isMainReleasesPage) {
                    if (count(S.RELEASE_NAV_LINK) === 0 && count(S.RELEASE_NAV_ITEM) === 0) {
                        problems.push(`版本导航 ${S.RELEASE_NAV_LINK}`);
                    }
                } else {
                    if (count(S.ASSETS_SUMMARY) === 0 && (count(S.ASSET_ROW) > 0 || count(S.RELEASE_NOTES_PANEL) === 0)) {
                        problems.push(`资产摘要挂载点 ${S.ASSETS_SUMMARY}`);
                    }
                    if (count(S.RELEASE_NOTES_PANEL) === 0) problems.push(`发布说明面板 ${S.RELEASE_NOTES_PANEL}`);
                }
                return problems;
            },
            reportSelectorProblems(problems) {
                if (!problems || problems.length === 0) return;
                console.warn(`[GRNE] 适配可能已失效,当前页面找不到: ${problems.join(';')}。相应功能会静默缺失,请核对 config.SELECTORS。`);
                const CN = GithubReleaseEnhancer.config.CLASS_NAMES;
                const btn = document.querySelector(`.${CN.FILTER_BUTTON}`);
                if (!btn || btn.dataset.ghreSelectorWarn === '1') return;
                btn.dataset.ghreSelectorWarn = '1';
                btn.title = `[GRNE] 适配可能已失效: ${problems.join(';')}`;
                const textSpan = btn.querySelector(`.${CN.FILTER_BUTTON_TEXT}`);
                if (textSpan && typeof textSpan.textContent === 'string' && !textSpan.textContent.startsWith('⚠')) {
                    textSpan.textContent = `⚠ ${textSpan.textContent}`;
                }
            },
            observer: {
                start() {
                    try {
                        const GRE = GithubReleaseEnhancer;
                        const mainContent = document.querySelector(GRE.config.SELECTORS.MAIN_CONTENT) || document.body;
                        let domChangeDebounceTimer;
                        let pendingElementNodes = [];
                        const callback = (mutationsList) => {
                            for (const mutation of mutationsList) {
                                for (const node of mutation.addedNodes) {
                                    if (node.nodeType === Node.ELEMENT_NODE) pendingElementNodes.push(node);
                                }
                            }
                            clearTimeout(domChangeDebounceTimer);
                            domChangeDebounceTimer = setTimeout(() => {
                                const elementNodes = pendingElementNodes;
                                pendingElementNodes = [];
                                this.handleChanges(elementNodes);
                            }, GRE.config.DEBOUNCE_DELAY);
                        };
                        const observer = new MutationObserver(callback);
                        observer.observe(mainContent, { childList: true, subtree: true });
                        GRE._scope?.add(() => {
                            observer.disconnect();
                            clearTimeout(domChangeDebounceTimer);
                        });
                    } catch (e) { console.error(`[GRNE@${location.pathname}] Error starting DOM observer:`, e); }
                },
                                handleChanges(elementNodes) {
                    const GRE = GithubReleaseEnhancer;
                    const S = GRE.config.SELECTORS;
                    let needsReleaseNotesUpdate = false;
                    let needsAssetFilterUpdate = false;
                    let needsDownloadBadgeUpdate = false;

                    if (!elementNodes || elementNodes.length === 0) return;

                    const CN = GRE.config.CLASS_NAMES;
                    const ownSelectors = `.${CN.DOWNLOAD_CHIP}, .${CN.DOWNLOAD_TOAST}`;
                    const assetChangeSelector = `${S.ASSET_LIST_CONTAINER}, ${S.ASSETS_SUMMARY}, ${S.ASSET_ROW}`;
                    const navBadgeSelector = `${S.RELEASE_NAV_LINK}, ${S.RELEASE_TAG_TITLE_LINK}`;
                    const isMainPage = GRE.store.state.isMainReleasesPage;

                    for (const node of elementNodes) {
                        if (node.matches?.(ownSelectors)) continue;
                        if (!needsReleaseNotesUpdate && (
                            GRE.utils.getReleaseNotesPanels(node).length > 0
                            || node.closest?.(S.RELEASE_NOTES_PANEL)
                        )) {
                            needsReleaseNotesUpdate = true;
                        }
                        if (!needsAssetFilterUpdate && !isMainPage && (node.matches(assetChangeSelector) || node.querySelector(assetChangeSelector))) {
                            needsAssetFilterUpdate = true;
                        }
                        if (!needsDownloadBadgeUpdate && isMainPage && (node.matches(navBadgeSelector) || node.querySelector(navBadgeSelector))) {
                            needsDownloadBadgeUpdate = true;
                        }
                        if (needsReleaseNotesUpdate && (needsAssetFilterUpdate || needsDownloadBadgeUpdate)) break;
                    }

                    if (needsReleaseNotesUpdate) {
                        requestAnimationFrame(() => GRE.core.releaseNotes.initializeExpansion());
                    }
                    if (needsAssetFilterUpdate) {
                        requestAnimationFrame(() => GRE.core.assetFilter.handleAssetLoad());
                    }
                    if (needsAssetFilterUpdate || needsDownloadBadgeUpdate) {
                        requestAnimationFrame(() => GRE.downloads.render());
                    }
                }
            },
        },

        settings: {
            isRegexRuleToken(token) {
                const head = String(token).trimStart().toLowerCase();
                return head.startsWith('regex:') || (head.startsWith('/') && head.length > 1);
            },
            parseHiddenKeywords(input) {
                if (!input || typeof input !== 'string') return [];
                const rules = [];
                let current = '', quote = null, depth = 0, tokenStarted = false;
                const pushRule = () => {
                    rules.push(current);
                    current = '';
                    depth = 0;
                    tokenStarted = false;
                };
                for (let i = 0; i < input.length; i++) {
                    const char = input[i];
                    if (quote) {
                        if (char === '\\' && input[i + 1] === quote) {
                            current += quote;
                            i++;
                        } else {
                            current += char;
                            if (char === quote) quote = null;
                        }
                        continue;
                    }
                    if ((char === "'" || char === '"') && !tokenStarted) {
                        quote = char;
                        current += char;
                        continue;
                    }
                    if (char === '\\' && i + 1 < input.length) {
                        current += char + input[i + 1];
                        i++;
                        tokenStarted = true;
                        continue;
                    }
                    if (char === ',') {
                        if (depth === 0) pushRule();
                        else current += char;
                        continue;
                    }
                    if ('([{'.includes(char)) {
                        if (this.isRegexRuleToken(current)) depth++;
                    } else if (')]}'.includes(char)) depth = Math.max(0, depth - 1);
                    if (!/\s/.test(char)) tokenStarted = true;
                    current += char;
                }
                pushRule();
                return rules.map(rule => rule.trim())
                    .map(rule => {
                        const first = rule[0];
                        return (first === "'" || first === '"') && rule.length > 1 && rule[rule.length - 1] === first
                            ? rule.slice(1, -1).trim()
                            : rule;
                    })
                    .filter(Boolean);
            },
            clampReleaseNotesHeight(value) {
                const C = GithubReleaseEnhancer.config;
                if (typeof value !== 'number' || Number.isNaN(value)) return C.RELEASE_NOTES_MAX_HEIGHT_DEFAULT;
                return Math.min(Math.max(value, 50), 2000);
            },
            loadUserSettings() {
                const GRE = GithubReleaseEnhancer;
                const C = GRE.config;
                const defaults = C.createDefaultSettings();

                let storedSettings = {};
                try { storedSettings = GM_getValue(C.STORAGE_KEY_SETTINGS, {}); } catch (e) { storedSettings = {}; }
                if (!storedSettings || typeof storedSettings !== 'object' || Array.isArray(storedSettings)) storedSettings = {};

                const loadedSettings = { ...defaults };
                loadedSettings.releaseNotesMaxHeight = this.clampReleaseNotesHeight(
                    typeof storedSettings.releaseNotesMaxHeight === 'number' ? storedSettings.releaseNotesMaxHeight : NaN
                );
                if (Array.isArray(storedSettings.hiddenKeywords)) loadedSettings.hiddenKeywords = storedSettings.hiddenKeywords.filter(k => typeof k === 'string' && k.trim());
                ['clickOutsideToCollapse', 'enableBestMatch', 'enableDownloadHistory', 'autoHistoryOnly', 'enableDownloadPrompt']
                    .forEach(k => { if (typeof storedSettings[k] === 'boolean') loadedSettings[k] = storedSettings[k]; });
                const enums = {
                    filterMode: ['smart', 'preferred'],
                    agnosticPlatformMode: ['auto', 'windows', 'linux', 'macos', ''],
                    downloadVersionAction: ['ask', 'set', 'record'],
                };
                for (const key in enums) { if (enums[key].includes(storedSettings[key])) loadedSettings[key] = storedSettings[key]; }
                if (storedSettings.preferredFilters && typeof storedSettings.preferredFilters === 'object' && !Array.isArray(storedSettings.preferredFilters)) {
                    const pf = { ...storedSettings.preferredFilters };
                    for (const key of ['selectedPlatforms', 'selectedArchs']) {
                        if (Array.isArray(pf[key])) pf[key] = new Set(pf[key].filter(x => typeof x === 'string'));
                        else delete pf[key];
                    }
                    GRE.config.SUPPLEMENTARY_FILTERS.forEach(({ stateKey }) => {
                        if (typeof pf[stateKey] !== 'boolean') delete pf[stateKey];
                    });
                    const allowedPrefKeys = new Set([
                        'selectedPlatforms', 'selectedArchs',
                        ...GRE.config.SUPPLEMENTARY_FILTERS.map(f => f.stateKey),
                    ]);
                    for (const key of Object.keys(pf)) {
                        if (!allowedPrefKeys.has(key)) delete pf[key];
                    }
                    loadedSettings.preferredFilters = pf;
                }

                GRE.store.setState(loadedSettings);
            },
            saveUserSettings(settingsToSave) {
                const GRE = GithubReleaseEnhancer;
                const C = GRE.config;

                try {
                    let currentSettings = GM_getValue(C.STORAGE_KEY_SETTINGS, {});
                    if (!currentSettings || typeof currentSettings !== 'object' || Array.isArray(currentSettings)) {
                        currentSettings = {};
                    }
                    const processedSettings = { ...settingsToSave };
                    if (processedSettings.preferredFilters) {
                        const prefsToSave = { ...processedSettings.preferredFilters };
                        ['selectedPlatforms', 'selectedArchs'].forEach(k => { if (prefsToSave[k] instanceof Set) prefsToSave[k] = Array.from(prefsToSave[k]); });
                        processedSettings.preferredFilters = prefsToSave;
                    }
                    GM_setValue(C.STORAGE_KEY_SETTINGS, { ...currentSettings, ...processedSettings });
                } catch (e) {
                    console.error('[GRNE] Failed to save settings:', e);
                    return false;
                }
                GRE.store.setState(settingsToSave);
                return true;
            },
            settingsFieldSpecs() {
                const S = GithubReleaseEnhancer.config.SELECTORS;
                return {
                    checkboxes: [
                        { id: S.SETTINGS_CLICK_OUTSIDE_CHECKBOX.slice(1), labelKey: 'settingsClickOutsideLabel', stateKey: 'clickOutsideToCollapse' },
                        { id: 'ghreBestMatchCheckbox', labelKey: 'settingsBestMatchLabel', stateKey: 'enableBestMatch' },
                        { id: 'ghreDownloadHistoryCheckbox', labelKey: 'settingsDownloadHistoryLabel', stateKey: 'enableDownloadHistory' },
                        { id: 'ghreHistoryOnlyAutoCheckbox', labelKey: 'historyOnlyAutoLabel', stateKey: 'autoHistoryOnly' },
                        { id: 'ghreDownloadPromptCheckbox', labelKey: 'downloadPromptLabel', stateKey: 'enableDownloadPrompt' },
                    ],
                    selects: [
                        {
                            id: 'ghreAgnosticPlatformSelect', labelKey: 'settingsAgnosticLabel', stateKey: 'agnosticPlatformMode', fallback: 'auto',
                            options: [['auto', 'settingsAgnosticAuto'], ['windows', 'Windows'], ['linux', 'Linux'], ['macos', 'macOS'], ['', 'settingsAgnosticNone']],
                        },
                        {
                            id: 'ghreDownloadActionSelect', labelKey: 'downloadActionLabel', stateKey: 'downloadVersionAction', fallback: 'ask',
                            options: [['ask', 'downloadActionAsk'], ['set', 'downloadActionSet'], ['record', 'downloadActionRecord']],
                        },
                    ],
                };
            },
            resetAllSettings() {
                const GRE = GithubReleaseEnhancer;
                GM_deleteValue(GRE.config.STORAGE_KEY_SETTINGS);
                location.reload();
            },
            showConfirmDialog({
                parent = document.body,
                className,
                idPrefix,
                titleKey,
                messageKey,
                confirmKey,
                onConfirm,
                focusAfterClose = null,
            }) {
                const GRE = GithubReleaseEnhancer;
                const { createElement, getText } = GRE.utils;
                parent.querySelector(`.${className}`)?.remove();
                const dialog = createElement('dialog', {
                    className, role: 'alertdialog',
                    'aria-labelledby': `${idPrefix}-title`, 'aria-describedby': `${idPrefix}-message`,
                });
                dialog.innerHTML = `<div id="${idPrefix}-title" class="ghre-confirm-title">${getText(titleKey)}</div>`
                    + `<div id="${idPrefix}-message" class="ghre-confirm-message">${getText(messageKey)}</div>`
                    + `<div class="ghre-confirm-actions"><button type="button" class="btn btn-sm" data-action="cancel">${getText('cancelButton')}</button>`
                    + `<button type="button" class="btn btn-sm btn-danger" data-action="confirm">${getText(confirmKey)}</button></div>`;
                const close = () => {
                    if (dialog.open) dialog.close();
                    dialog.remove();
                    if (focusAfterClose) focusAfterClose.focus?.({ preventScroll: true });
                };
                dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
                dialog.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const btn = e.target.closest('button');
                    if (!btn) return;
                    if (btn.dataset.action === 'confirm') { close(); onConfirm(); }
                    else if (btn.dataset.action === 'cancel') close();
                });
                parent.appendChild(dialog);
                if (typeof dialog.showModal === 'function') dialog.showModal();
                else dialog.setAttribute('open', '');
                dialog.querySelector('[data-action="cancel"]')?.focus?.({ preventScroll: true });
            },
            showResetConfirmation(overlay) {
                const GRE = GithubReleaseEnhancer;
                const CN = GRE.config.CLASS_NAMES;
                this.showConfirmDialog({
                    parent: overlay,
                    className: CN.RESET_CONFIRM_DIALOG,
                    idPrefix: 'ghre-reset',
                    titleKey: 'resetConfirmationTitle',
                    messageKey: 'resetConfirmationMessage',
                    confirmKey: 'resetConfirmButton',
                    onConfirm: () => this.resetAllSettings(),
                    focusAfterClose: overlay.querySelector(GRE.config.SELECTORS.SETTINGS_RESET_BUTTON),
                });
            },
            createSettingsPanel() {
                try {
                    const GRE = GithubReleaseEnhancer;
                    const { CLASS_NAMES: CN, SELECTORS: S } = GRE.config;
                    const { createElement } = GRE.utils;
                    const state = GRE.store.state;

                    if (document.querySelector(`.${CN.SETTINGS_OVERLAY}`)) {
                        return;
                    }

                    const settingsOverlayElement = createElement('dialog', {
                        className: CN.SETTINGS_OVERLAY, 'aria-labelledby': 'ghre-settings-title-id',
                    });

                    const settingsPanelElement = createElement('div', {
                        className: CN.SETTINGS_PANEL,
                    });

                    const specs = this.settingsFieldSpecs();
                    const selectBlock = (id) => {
                        const { labelKey, options } = specs.selects.find(s => s.id === id);
                        return `<div class="${CN.SETTINGS_FORM_GROUP}"><label for="${id}" class="${CN.SETTINGS_LABEL}">${GRE.utils.getText(labelKey)}</label><select id="${id}" class="${CN.SETTINGS_INPUT}">${options.map(([value, textKey]) => `<option value="${value}">${GRE.utils.getText(textKey)}</option>`).join('')}</select></div>`;
                    };
                    const checkboxBlock = ({ id, labelKey, stateKey }) => `<div class="ghre-checkbox-group ${CN.SETTINGS_FORM_GROUP}"><input type="checkbox" id="${id}"${state[stateKey] ? ' checked' : ''}><label for="${id}" class="${CN.SETTINGS_LABEL}" style="margin-bottom:0;">${GRE.utils.getText(labelKey)}</label></div>`;
                    const maxHeightId = S.SETTINGS_MAX_HEIGHT_INPUT.substring(1);
                    const hiddenRulesId = S.SETTINGS_HIDDEN_RULES_TEXTAREA.substring(1);

                    let panelHTML = `<div id="ghre-settings-title-id" class="${CN.SETTINGS_TITLE}">${GRE.utils.getText('settingsPanelTitle')}</div>`;
                    panelHTML += `<div class="${CN.SETTINGS_FORM_GROUP}"><label class="${CN.SETTINGS_LABEL}">${GRE.utils.getText('filterModeLabel')}</label><div class="ghre-radio-group-container"><div class="ghre-radio-group"><input type="radio" id="ghre-radio-smart" name="filterMode" value="smart"><label for="ghre-radio-smart" class="${CN.SETTINGS_LABEL}" style="margin-bottom:0;">${GRE.utils.getText('intelligentFilterLabel')}</label></div><div class="ghre-pref-group"><div class="ghre-radio-group"><input type="radio" id="ghre-radio-preferred" name="filterMode" value="preferred"><label for="ghre-radio-preferred" class="${CN.SETTINGS_LABEL}" style="margin-bottom:0;">${GRE.utils.getText('preferredFilterLabel')}</label></div><button type="button" class="btn btn-sm" id="ghreSavePrefsBtn" style="margin-left: 4px;">${GRE.utils.getText('savePrefsButton')}</button></div></div></div>`;
                    panelHTML += `<div class="${CN.SETTINGS_FORM_GROUP}"><label for="${maxHeightId}" class="${CN.SETTINGS_LABEL}">${GRE.utils.getText('settingsMaxHeightLabel')}</label><input type="number" id="${maxHeightId}" class="${CN.SETTINGS_INPUT}" min="50" step="10"></div>`;
                    panelHTML += selectBlock('ghreAgnosticPlatformSelect');
                    panelHTML += `<div class="${CN.SETTINGS_FORM_GROUP}"><label for="${hiddenRulesId}" class="${CN.SETTINGS_LABEL}">${GRE.utils.getText('settingsHiddenRuleLabel')}</label><textarea id="${hiddenRulesId}" class="${CN.SETTINGS_TEXTAREA}" placeholder="${GRE.utils.getText('settingsHiddenRulePlaceholder')}"></textarea></div>`;
                    panelHTML += specs.checkboxes.map(checkboxBlock).join('');
                    panelHTML += selectBlock('ghreDownloadActionSelect');
                    panelHTML += `<div class="${CN.SETTINGS_FORM_GROUP}"><div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;"><label class="${CN.SETTINGS_LABEL}" style="margin-bottom:0;">${GRE.utils.getText('settingsHistoryLabel')}</label><span id="ghreHistoryUsage" style="font-size:12px; color:var(--fgColor-muted); white-space:nowrap;"></span></div><div style="display:flex; gap:8px;"><button type="button" class="btn btn-sm" id="ghreHistoryExportBtn" style="flex:1 1 0;">${GRE.utils.getText('historyExportLabel')}</button><button type="button" class="btn btn-sm" id="ghreHistoryImportBtn" style="flex:1 1 0;">${GRE.utils.getText('historyImportLabel')}</button></div></div>`;

                    const actionsContainer = createElement('div', { className: CN.SETTINGS_ACTIONS });
                    const resetButton = createElement('button', { type: 'button', className: `btn btn-danger ${CN.SETTINGS_BUTTON}`, dataset: { action: 'reset' }, textContent: GRE.utils.getText('settingsResetButton') });
                    const spacer = createElement('div', { style: { flexGrow: '1' } });
                    const cancelButton = createElement('button', { type: 'button', className: `btn ${CN.SETTINGS_BUTTON}`, dataset: { action: 'cancel' }, textContent: GRE.utils.getText('cancelButton') });
                    const saveButton = createElement('button', { type: 'button', className: `btn btn-primary ${CN.SETTINGS_BUTTON}`, dataset: { action: 'save' }, textContent: GRE.utils.getText('settingsSaveButton') });

                    actionsContainer.append(resetButton, spacer, cancelButton, saveButton);
                    settingsPanelElement.innerHTML = panelHTML;
                    settingsPanelElement.appendChild(actionsContainer);

                    settingsOverlayElement.appendChild(settingsPanelElement);
                    document.body.appendChild(settingsOverlayElement);

                    const savePrefsBtn = settingsPanelElement.querySelector('#ghreSavePrefsBtn');
                    const preferredRadio = settingsPanelElement.querySelector('input[name="filterMode"][value="preferred"]');
                    const smartRadio = settingsPanelElement.querySelector('input[name="filterMode"][value="smart"]');

                    const updateSavePrefsBtnState = () => {
                        savePrefsBtn.disabled = !preferredRadio.checked;
                    };

                    preferredRadio.addEventListener('change', updateSavePrefsBtnState);
                    smartRadio.addEventListener('change', updateSavePrefsBtnState);
                    updateSavePrefsBtnState();

                    savePrefsBtn.addEventListener('click', (e) => {
                        e.preventDefault();
                        const saved = this.saveUserSettings({
                            preferredFilters: GRE.core.assetFilter.getCurrentFilters(GRE.store.state),
                        });
                        const btn = e.target;
                        const originalText = btn.textContent;
                        btn.textContent = GRE.utils.getText(saved ? 'prefsSavedAlert' : 'settingsSaveFailed');
                        btn.disabled = saved;
                        setTimeout(() => {
                           btn.textContent = originalText;
                           updateSavePrefsBtnState();
                        }, 2000);
                    });

                    settingsPanelElement.querySelector('#ghreHistoryExportBtn').addEventListener('click', (e) => {
                        e.preventDefault();
                        GRE.downloads.exportHistory();
                    });
                    settingsPanelElement.querySelector('#ghreHistoryImportBtn').addEventListener('click', (e) => {
                        e.preventDefault();
                        GRE.downloads.importHistoryFromFile();
                    });

                    settingsPanelElement.querySelector(S.SETTINGS_RESET_BUTTON).addEventListener('click', (e) => {
                        e.preventDefault();
                        this.showResetConfirmation(settingsOverlayElement);
                    });

                    const saveSettingsBtn = settingsPanelElement.querySelector(S.SETTINGS_SAVE_BUTTON);
                    saveSettingsBtn.addEventListener('click', (e) => {
                        e.preventDefault();
                        const maxHeight = parseInt(settingsPanelElement.querySelector(S.SETTINGS_MAX_HEIGHT_INPUT).value, 10);
                        const hiddenKeywords = this.parseHiddenKeywords(settingsPanelElement.querySelector(S.SETTINGS_HIDDEN_RULES_TEXTAREA).value);
                        const filterMode = settingsPanelElement.querySelector('input[name="filterMode"]:checked').value;
                        const values = {};
                        specs.checkboxes.forEach(({ id, stateKey }) => { values[stateKey] = settingsPanelElement.querySelector(`#${id}`).checked; });
                        specs.selects.forEach(({ id, stateKey }) => { const el = settingsPanelElement.querySelector(`#${id}`); if (el) values[stateKey] = el.value; });

                        const saved = this.saveUserSettings({
                            releaseNotesMaxHeight: this.clampReleaseNotesHeight(maxHeight),
                            hiddenKeywords,
                            filterMode: filterMode,
                            ...values,
                        });
                        if (!saved) {
                            saveSettingsBtn.textContent = GRE.utils.getText('settingsSaveFailed');
                            setTimeout(() => { saveSettingsBtn.textContent = GRE.utils.getText('settingsSaveButton'); }, 2000);
                            return;
                        }
                        this.hideSettingsPanel();
                        if (!GRE.store.state.isMainReleasesPage) {
                            GRE.core.assetFilter.preScanAssetsForAvailableFilters();
                        }
                        GRE.core.assetFilter.resetHistoryOnlyOverride();
                        GRE.actions.initializeFilterStates();
                        GRE.downloads.render();
                    });

                    settingsPanelElement.querySelector(S.SETTINGS_CANCEL_BUTTON).addEventListener('click', (e) => {
                        e.preventDefault();
                        this.hideSettingsPanel();
                    });
                    settingsOverlayElement.addEventListener('click', (e) => {
                        if (e.target === settingsOverlayElement) {
                            if (!settingsOverlayElement.querySelector(`.${CN.RESET_CONFIRM_DIALOG}`)) {
                                this.hideSettingsPanel();
                            }
                        }
                    });

                    GRE.store.setState({ settingsOverlayElement });
                } catch (error) {
                    console.error(`[GRNE@${location.pathname}] Failed to create settings panel:`, error);
                }
            },
            quoteHiddenRule(rule) {
                const k = String(rule);
                if (!/[,\s]/.test(k)) return k;
                if (k.includes("'") && !k.includes('"')) return `"${k}"`;
                return `'${k.replace(/'/g, "\\'")}'`;
            },
            syncSettingsPanelFields(panel) {
                const GRE = GithubReleaseEnhancer;
                const S = GRE.config.SELECTORS;
                panel.querySelector(`input[name="filterMode"][value="${GRE.store.state.filterMode}"]`).checked = true;
                panel.querySelector('#ghreSavePrefsBtn').disabled = GRE.store.state.filterMode !== 'preferred';
                panel.querySelector(S.SETTINGS_MAX_HEIGHT_INPUT).value = GRE.store.state.releaseNotesMaxHeight;
                panel.querySelector(S.SETTINGS_HIDDEN_RULES_TEXTAREA).value = GRE.store.state.hiddenKeywords.map(k => this.quoteHiddenRule(k)).join(', ');
                const specs = this.settingsFieldSpecs();
                specs.checkboxes.forEach(({ id, stateKey }) => { panel.querySelector(`#${id}`).checked = !!GRE.store.state[stateKey]; });
                specs.selects.forEach(({ id, stateKey, fallback }) => {
                    const el = panel.querySelector(`#${id}`);
                    if (!el) return;
                    const value = GRE.store.state[stateKey];
                    el.value = value === undefined || value === null ? fallback : value;
                });
                const usageEl = panel.querySelector('#ghreHistoryUsage');
                if (usageEl) {
                    const used = Object.values(GRE.downloads.loadHistory())
                        .reduce((n, repoHist) => n + (Array.isArray(repoHist.entries) ? repoHist.entries.length : 0), 0);
                    usageEl.textContent = GRE.utils.getText('historyUsageLabel')
                        .replace('{used}', used)
                        .replace('{max}', GRE.config.MAX_DOWNLOADS_TOTAL);
                }
            },
            showSettingsPanel() {
                const GRE = GithubReleaseEnhancer;
                let { settingsOverlayElement } = GRE.store.state;

                if (!settingsOverlayElement || !document.body.contains(settingsOverlayElement)) {
                    this.createSettingsPanel();
                    settingsOverlayElement = GRE.store.state.settingsOverlayElement;
                }

                if (settingsOverlayElement) {
                   const panel = settingsOverlayElement.querySelector(`.${GRE.config.CLASS_NAMES.SETTINGS_PANEL}`);
                   this.syncSettingsPanelFields(panel);
                   settingsOverlayElement.querySelector(`.${GRE.config.CLASS_NAMES.RESET_CONFIRM_DIALOG}`)?.remove();
                   if (typeof settingsOverlayElement.showModal === 'function' && !settingsOverlayElement.open) {
                       settingsOverlayElement.showModal();
                   } else {
                       settingsOverlayElement.style.display = 'flex';
                   }
                }
            },
            hideSettingsPanel() {
                const { settingsOverlayElement } = GithubReleaseEnhancer.store.state;
                if (settingsOverlayElement) {
                    settingsOverlayElement.querySelector(`.${GithubReleaseEnhancer.config.CLASS_NAMES.RESET_CONFIRM_DIALOG}`)?.remove();
                    if (typeof settingsOverlayElement.close === 'function' && settingsOverlayElement.open) {
                        settingsOverlayElement.close();
                    } else {
                        settingsOverlayElement.style.display = 'none';
                    }
                }
            },
            registerMenu() {
                const GRE = GithubReleaseEnhancer;
                GM_registerMenuCommand(GRE.utils.getText('settingsMenuName'), () => GRE.settings.showSettingsPanel());
                GM_registerMenuCommand(GRE.utils.getText('clearHistoryMenuName'), () => GRE.downloads.confirmClearHistory());
            }
        },

        downloads: {
            _history: null,
            _promptTimer: null,
            _isTriggeringDownload: false,
            _isTriggeringDownloadTimer: null,

            _repoKey(path = window.location.pathname) {
                const seg = path.split('/').filter(Boolean);
                return seg.length >= 2 ? `${seg[0]}/${seg[1]}`.toLowerCase() : '';
            },
            getCurrentRepoContext() {
                const repo = this._repoKey();
                return { repo, repoHist: repo ? this.getRepoHistory(repo) : null };
            },
            normalizeRepoHistory(repoData) {
                const C = GithubReleaseEnhancer.config;
                if (!repoData || typeof repoData !== 'object' || Array.isArray(repoData)) return null;
                const normalized = {
                    entries: (Array.isArray(repoData.entries) ? repoData.entries : [])
                        .filter(e => e && typeof e === 'object' && typeof e.tag === 'string' && typeof e.asset === 'string'
                            && Number.isFinite(e.ts) && e.ts > 0)
                        .map(e => ({ tag: e.tag, asset: e.asset, ts: e.ts }))
                        .sort((x, y) => y.ts - x.ts)
                        .slice(0, C.MAX_DOWNLOADS_PER_REPO),
                };
                if (typeof repoData.currentTag === 'string' && repoData.currentTag) normalized.currentTag = repoData.currentTag;
                if (typeof repoData.currentAsset === 'string' && repoData.currentAsset) normalized.currentAsset = repoData.currentAsset;
                return (normalized.entries.length > 0 || normalized.currentTag) ? normalized : null;
            },
            mergeHistoryEntries(targetEntries, incomingEntries) {
                const added = [], updated = [];
                incomingEntries.forEach(e => {
                    const same = targetEntries.find(x => x.tag === e.tag && x.asset === e.asset);
                    if (!same) {
                        const fresh = { tag: e.tag, asset: e.asset, ts: e.ts };
                        targetEntries.push(fresh);
                        added.push(fresh);
                    } else if (e.ts > same.ts) {
                        same.ts = e.ts;
                        updated.push(same);
                    }
                });
                return { added, updated };
            },
            _mergeRepoHistory(a, b) {
                const C = GithubReleaseEnhancer.config;
                const entries = a.entries.map(e => ({ tag: e.tag, asset: e.asset, ts: e.ts }));
                this.mergeHistoryEntries(entries, b.entries);
                entries.sort((x, y) => y.ts - x.ts);
                if (entries.length > C.MAX_DOWNLOADS_PER_REPO) entries.length = C.MAX_DOWNLOADS_PER_REPO;
                const pick = [a, b]
                    .filter(h => h.currentTag)
                    .map(h => ({
                        hist: h,
                        entry: entries.find(e => e.tag === h.currentTag
                            && (!h.currentAsset || e.asset === h.currentAsset)),
                    }))
                    .filter(x => !!x.entry)
                    .sort((x, y) => y.entry.ts - x.entry.ts)[0];
                const merged = { entries };
                if (pick) {
                    merged.currentTag = pick.hist.currentTag;
                    if (pick.hist.currentAsset) merged.currentAsset = pick.hist.currentAsset;
                }
                return merged;
            },
            loadHistory() {
                if (this._history) return this._history;
                const C = GithubReleaseEnhancer.config;
                let raw = null;
                try { raw = GM_getValue(C.STORAGE_KEY_DOWNLOADS, {}); } catch (e) { raw = null; }
                this._history = {};
                if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return this._history;
                for (const repo in raw) {
                    const normalized = this.normalizeRepoHistory(raw[repo]);
                    if (!normalized) continue;
                    const key = String(repo).toLowerCase();
                    const existing = this._history[key];
                    this._history[key] = existing ? this._mergeRepoHistory(existing, normalized) : normalized;
                }
                this.dropEmptyRepoShells();
                return this._history;
            },
            saveHistory() {
                try {
                    GM_setValue(GithubReleaseEnhancer.config.STORAGE_KEY_DOWNLOADS, this._history);
                    return true;
                } catch (e) {
                    console.error('[GRNE] Failed to save download history:', e);
                    return false;
                }
            },
            getRepoHistory(repo) {
                const hist = this.loadHistory();
                return hist[repo] || null;
            },
            compareVersions(a, b) {
                const parse = (input) => {
                    const m = String(input).trim().toLowerCase().replace(/^v(?=\d)/, '')
                        .match(/^(\d+(?:\.\d+)*)(?:-([0-9a-z][0-9a-z.-]*))?(?:\+[0-9a-z.-]+)?$/);
                    if (!m) return null;
                    return {
                        nums: m[1].split('.').map(Number),
                        pre: m[2] ? m[2].split('.').map(pr => /^\d+$/.test(pr) ? [0, Number(pr)] : [1, pr]) : null,
                    };
                };
                const pa = parse(a), pb = parse(b);
                if (!pa || !pb) return null;
                const sign = (x, y) => (x > y ? 1 : x < y ? -1 : 0);
                const strSign = (x, y) => { const c = String(x).localeCompare(String(y)); return c > 0 ? 1 : c < 0 ? -1 : 0; };
                const compareNums = (x, y) => {
                    for (let i = 0, len = Math.max(x.length, y.length); i < len; i++) {
                        const r = sign(x[i] || 0, y[i] || 0);
                        if (r) return r;
                    }
                    return 0;
                };
                const numResult = compareNums(pa.nums, pb.nums);
                if (numResult) return numResult;
                if (!pa.pre || !pb.pre) return pa.pre === pb.pre ? 0 : (pa.pre ? -1 : 1);
                for (let i = 0, len = Math.max(pa.pre.length, pb.pre.length); i < len; i++) {
                    const x = pa.pre[i], y = pb.pre[i];
                    if (!x) return -1;
                    if (!y) return 1;
                    const r = sign(x[0], y[0]) || (x[0] === 0 ? sign(x[1], y[1]) : strSign(x[1], y[1]));
                    if (r) return r;
                }
                return 0;
            },
            _recordEntry(repo, tag, asset) {
                const C = GithubReleaseEnhancer.config;
                const hist = this.loadHistory();
                if (!hist[repo]) hist[repo] = { entries: [] };
                const repoHist = hist[repo];
                if (!Array.isArray(repoHist.entries)) repoHist.entries = [];
                const now = Date.now();
                const existing = repoHist.entries.find(e => e && e.tag === tag && e.asset === asset);
                if (existing) { existing.ts = now; } else { repoHist.entries.push({ tag, asset, ts: now }); }
                repoHist.entries.sort((x, y) => y.ts - x.ts);
                if (repoHist.entries.length > C.MAX_DOWNLOADS_PER_REPO) repoHist.entries.length = C.MAX_DOWNLOADS_PER_REPO;
                return { prevCurrent: repoHist.currentTag || null, repoHist };
            },
            _applyCurrent(repoHist, tag, asset) {
                if (!repoHist) return;
                repoHist.currentTag = tag;
                if (asset) repoHist.currentAsset = asset;
            },
            _commitHistory() {
                this.pruneGlobalHistory();
                this.saveHistory();
            },
            _actionMode() {
                return GithubReleaseEnhancer.store?.state?.downloadVersionAction || 'ask';
            },
            _shouldAutoSetCurrent(tag, prevCurrent) {
                const mode = this._actionMode();
                if (mode === 'set') return true;
                if (mode === 'record') return false;
                if (!prevCurrent) return true;
                const cmp = this.compareVersions(tag, prevCurrent);
                return cmp !== null && cmp > 0;
            },
            recordDownload(repo, tag, asset) {
                const { prevCurrent, repoHist } = this._recordEntry(repo, tag, asset);
                if (this._shouldAutoSetCurrent(tag, prevCurrent)) {
                    this._applyCurrent(repoHist, tag, asset);
                }
                this._commitHistory();
            },
            _endTriggeredDownload() {
                this._isTriggeringDownload = false;
                if (this._isTriggeringDownloadTimer) {
                    clearTimeout(this._isTriggeringDownloadTimer);
                    this._isTriggeringDownloadTimer = null;
                }
            },
            triggerAnchorDownload(url, { filename = '', removeDelay = 0 } = {}) {
                const a = GithubReleaseEnhancer.utils.createElement('a', { href: url });
                if (filename) a.download = filename;
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                if (removeDelay > 0) setTimeout(() => a.remove(), removeDelay);
                else a.remove();
            },
            _triggerDownload(url) {
                this._isTriggeringDownload = true;
                if (this._isTriggeringDownloadTimer) clearTimeout(this._isTriggeringDownloadTimer);
                this._isTriggeringDownloadTimer = setTimeout(() => this._endTriggeredDownload(), 1000);
                this.triggerAnchorDownload(url, { removeDelay: 1000 });
            },
            _recordAndRender(repo, tag, asset) {
                this.recordDownload(repo, tag, asset);
                this.render();
            },
            _finalizePrompt(ctx, { setCurrent = false, rememberAction = null, remember = null } = {}) {
                this.hideVersionPrompt();
                const { repoHist } = this._recordEntry(ctx.repo, ctx.tag, ctx.asset);
                if (setCurrent) this._applyCurrent(repoHist, ctx.tag, ctx.asset);
                this._commitHistory();
                this.render();
                if (rememberAction && remember && remember()) {
                    GithubReleaseEnhancer.settings.saveUserSettings({ downloadVersionAction: rememberAction });
                }
                this._triggerDownload(ctx.downloadUrl);
            },
            promptSetCurrent(ctx) {
                const GRE = GithubReleaseEnhancer;
                const CN = GRE.config.CLASS_NAMES;
                this.hideVersionPrompt();
                const t = (k) => GRE.utils.getText(k);
                let msgText;
                if (ctx.cmp === 0 && ctx.currentAsset && ctx.asset !== ctx.currentAsset) {
                    msgText = t('promptDiffAsset').replace('{curAsset}', ctx.currentAsset).replace('{asset}', ctx.asset);
                } else if (ctx.cmp !== null && ctx.cmp < 0) {
                    msgText = t('promptOlderVersion').replace('{cur}', ctx.currentTag).replace('{tag}', ctx.tag).replace('{asset}', ctx.asset);
                } else {
                    msgText = t('promptGeneric').replace('{cur}', ctx.currentTag).replace('{tag}', ctx.tag).replace('{asset}', ctx.asset);
                }
                const toast = GRE.utils.createElement('dialog', { className: CN.DOWNLOAD_TOAST, 'aria-labelledby': 'ghreDlToastMsg' });
                const msg = GRE.utils.createElement('span', { id: 'ghreDlToastMsg', textContent: msgText });
                const rememberLabel = GRE.utils.createElement('label', { className: CN.DOWNLOAD_TOAST_REMEMBER });
                const rememberInput = GRE.utils.createElement('input', { type: 'checkbox' });
                const rememberText = GRE.utils.createElement('span', { textContent: GRE.utils.getText('rememberChoiceLabel') });
                rememberLabel.appendChild(rememberInput);
                rememberLabel.appendChild(rememberText);
                const setBtn = GRE.utils.createElement('button', { type: 'button', className: `btn btn-sm btn-primary ${CN.DOWNLOAD_TOAST_BTN}`, textContent: GRE.utils.getText('setCurrentButton') });
                const keepBtn = GRE.utils.createElement('button', { type: 'button', className: `btn btn-sm ${CN.DOWNLOAD_TOAST_BTN}`, textContent: GRE.utils.getText('recordOnlyButton') });
                const cancelBtn = GRE.utils.createElement('button', { type: 'button', className: `btn btn-sm ${CN.DOWNLOAD_TOAST_BTN}`, textContent: GRE.utils.getText('cancelButton') });
                const remember = () => rememberInput.checked;
                setBtn.addEventListener('click', () => this._finalizePrompt(ctx, { setCurrent: true, rememberAction: 'set', remember }));
                keepBtn.addEventListener('click', () => this._finalizePrompt(ctx, { rememberAction: 'record', remember }));
                cancelBtn.addEventListener('click', () => {
                    this.hideVersionPrompt();
                });
                toast.appendChild(msg);
                toast.appendChild(setBtn);
                toast.appendChild(keepBtn);
                toast.appendChild(cancelBtn);
                toast.appendChild(rememberLabel);
                const onBackdropClick = (e) => { if (e.target === toast) this.hideVersionPrompt(); };
                toast.addEventListener('click', onBackdropClick);
                toast.addEventListener('cancel', () => this.hideVersionPrompt());
                document.body.appendChild(toast);
                if (typeof toast.showModal === 'function') {
                    toast.showModal();
                } else {
                    toast.style.display = 'flex';
                }
                this._promptTimer = setTimeout(() => {
                    this._finalizePrompt(ctx); // 超时 = 仅记录 + 继续下载
                }, GRE.config.DOWNLOAD_PROMPT_TIMEOUT);
            },
            hideVersionPrompt() {
                const CN = GithubReleaseEnhancer.config.CLASS_NAMES;
                if (this._promptTimer) {
                    clearTimeout(this._promptTimer);
                    this._promptTimer = null;
                }
                const toast = document.querySelector(`.${CN.DOWNLOAD_TOAST}`);
                if (!toast) return;
                if (typeof toast.close === 'function' && toast.open) toast.close();
                toast.remove();
            },
            pruneGlobalHistory() {
                const C = GithubReleaseEnhancer.config;
                let total = 0;
                const candidates = [];
                for (const repo in this._history) {
                    const repoHist = this._history[repo];
                    const entries = repoHist && repoHist.entries;
                    if (!Array.isArray(entries)) continue;
                    total += entries.length;
                    const { currentTag, currentAsset } = repoHist;
                    entries.forEach(entry => {
                        const isCurrent = currentTag && entry.tag === currentTag
                            && (!currentAsset || entry.asset === currentAsset);
                        if (!isCurrent && typeof entry.ts === 'number') candidates.push({ repo, entry });
                    });
                }
                if (total > C.MAX_DOWNLOADS_TOTAL) {
                    candidates.sort((x, y) => x.entry.ts - y.entry.ts);
                    candidates.slice(0, total - C.MAX_DOWNLOADS_TOTAL).forEach(({ repo, entry }) => {
                        const entries = this._history[repo].entries;
                        const idx = entries.indexOf(entry);
                        if (idx !== -1) entries.splice(idx, 1);
                    });
                }
                this.dropEmptyRepoShells();
            },
            dropEmptyRepoShells() {
                for (const repo of Object.keys(this._history)) {
                    const repoHist = this._history[repo];
                    if (!repoHist || !Array.isArray(repoHist.entries) || repoHist.entries.length === 0) {
                        delete this._history[repo];
                    }
                }
            },
            confirmClearHistory() {
                const GRE = GithubReleaseEnhancer;
                GRE.settings.showConfirmDialog({
                    className: GRE.config.CLASS_NAMES.CONFIRM_DIALOG,
                    idPrefix: 'ghre-clear',
                    titleKey: 'clearHistoryConfirmTitle',
                    messageKey: 'clearHistoryConfirmMessage',
                    confirmKey: 'clearHistoryConfirmButton',
                    onConfirm: () => this.clearHistory(),
                });
            },
            clearHistory() {
                this._history = {};
                GM_deleteValue(GithubReleaseEnhancer.config.STORAGE_KEY_DOWNLOADS);
                this.render();
            },
            buildHistoryExportText() {
                return JSON.stringify({
                    app: 'GitHub-Releases-Navigation-Enhancer',
                    schema: 1,
                    exportedAt: new Date().toISOString(),
                    history: this.loadHistory(),
                }, null, 2);
            },
            exportHistory() {
                try {
                    const url = URL.createObjectURL(new Blob([this.buildHistoryExportText()], { type: 'application/json' }));
                    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
                    this.triggerAnchorDownload(url, { filename: `ghre-history-${stamp}.json` });
                    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* 已释放 */ } }, 1000);
                } catch (e) {
                    console.error('[GRNE@' + location.pathname + '] 导出下载历史失败:', e);
                }
            },
            importHistoryText(text) {
                const C = GithubReleaseEnhancer.config;
                let payload = null;
                try { payload = JSON.parse(String(text || '')); } catch (e) { return { ok: false, reason: 'parse' }; }
                const incoming = payload && typeof payload === 'object' && payload.history && typeof payload.history === 'object'
                    ? payload.history : payload;
                if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return { ok: false, reason: 'shape' };

                const hist = this.loadHistory();
                let repos = 0, added = 0, updated = 0;
                for (const repo in incoming) {
                    if (!/^[^/]+\/[^/]+$/.test(repo)) continue;
                    const incomingRepo = this.normalizeRepoHistory(incoming[repo]);
                    if (!incomingRepo) continue;
                    repos++;
                    const repoKey = String(repo).toLowerCase();
                    if (!hist[repoKey]) hist[repoKey] = { entries: [] };
                    const target = hist[repoKey];
                    if (!Array.isArray(target.entries)) target.entries = [];
                    const { added: addedEntries, updated: touchedEntries } = this.mergeHistoryEntries(target.entries, incomingRepo.entries);
                    target.entries.sort((x, y) => y.ts - x.ts);
                    if (target.entries.length > C.MAX_DOWNLOADS_PER_REPO) target.entries.length = C.MAX_DOWNLOADS_PER_REPO;
                    added += addedEntries.filter(e => target.entries.includes(e)).length;
                    updated += touchedEntries.filter(e => target.entries.includes(e)).length;
                    if (!target.currentTag && incomingRepo.currentTag) {
                        target.currentTag = incomingRepo.currentTag;
                        if (incomingRepo.currentAsset) target.currentAsset = incomingRepo.currentAsset;
                    }
                }
                if (repos === 0) return { ok: false, reason: 'empty' };
                this._commitHistory();
                return { ok: true, repos, added, updated };
            },
            importHistoryFromFile() {
                const GRE = GithubReleaseEnhancer;
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.json,application/json';
                input.style.display = 'none';
                const done = (result) => {
                    input.remove();
                    if (result.ok) {
                        this.render();
                        GRE.core.assetFilter.refreshHistoryView();
                        const msg = GRE.utils.getText('historyImportDone')
                            .replace('{repos}', result.repos).replace('{added}', result.added).replace('{updated}', result.updated);
                        alert(msg);
                    } else {
                        alert(GRE.utils.getText('historyImportFailed'));
                    }
                };
                input.addEventListener('change', () => {
                    const file = input.files && input.files[0];
                    if (!file) { input.remove(); return; }
                    const reader = new FileReader();
                    reader.onload = () => done(this.importHistoryText(reader.result));
                    reader.onerror = () => done({ ok: false, reason: 'read' });
                    reader.readAsText(file);
                }, { once: true });
                input.addEventListener('cancel', () => input.remove(), { once: true });
                window.addEventListener('focus', () => {
                    setTimeout(() => { if (!input.files || input.files.length === 0) input.remove(); }, 1000);
                }, { once: true });
                document.body.appendChild(input);
                input.click();
            },
            handleDocumentClick(event) {
                const GRE = GithubReleaseEnhancer;
                if (!GRE.store || !GRE.store.state || !GRE.store.state.enableDownloadHistory) return;
                const link = event.target && event.target.closest ? event.target.closest(GithubReleaseEnhancer.config.SELECTORS.DOWNLOAD_LINK) : null;
                if (!link) return;
                try {
                    const info = GRE.utils.getReleasePathInfo(new URL(link.href, window.location.href).pathname);
                    if (!info || info.kind !== 'download') return;
                    const { repo, tag, asset } = info;

                    if (this._isTriggeringDownload) {
                        this._endTriggeredDownload();
                        this._recordAndRender(repo, tag, asset);
                        return;
                    }

                    const button = event.button ?? 0;
                    const isModifiedClick = event.type === 'auxclick' || button !== 0
                        || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
                    if (isModifiedClick) {
                        if (event.type !== 'auxclick' || event.button === 1) this._recordAndRender(repo, tag, asset);
                        return;
                    }

                    const hist = this.getRepoHistory(repo);
                    const currentTag = hist?.currentTag || null;
                    const currentAsset = hist?.currentAsset || null;

                    if (!currentTag || (tag === currentTag && asset === currentAsset)) {
                        this._recordAndRender(repo, tag, asset);
                        return;
                    }

                    const mode = this._actionMode();
                    const cmp = this.compareVersions(tag, currentTag);
                    if (mode !== 'ask' || this._shouldAutoSetCurrent(tag, currentTag)) {
                        this._recordAndRender(repo, tag, asset);
                        return;
                    }

                    const enablePrompt = GRE.store.state.enableDownloadPrompt !== false;
                    if (enablePrompt && event.type === 'click') {
                        this.promptSetCurrent({
                            repo, tag, asset, currentTag, currentAsset, cmp,
                            downloadUrl: link.href
                        });
                        event.preventDefault();
                        event.stopPropagation();
                    } else {
                        this._recordAndRender(repo, tag, asset);
                    }
                } catch (e) { console.error('[GRNE] download tracking failed:', e); }
            },
            render() {
                const GRE = GithubReleaseEnhancer;
                if (!GRE.store || !GRE.store.state) return;
                if (!GRE.store.state.enableDownloadHistory) {
                    this.clearRendered();
                    return;
                }
                const { repo, repoHist } = this.getCurrentRepoContext();
                if (!repo) return;
                if (GRE.store.state.isMainReleasesPage) {
                    this.renderNavIcons(repoHist);
                } else {
                    const parsedAssets = GRE.core.assetFilter.getParsedAssets();
                    const historyMatched = GRE.core.assetFilter.getHistoryMatchedElements(parsedAssets);
                    this.renderTagChip(repoHist, historyMatched.size);
                    GRE.core.assetFilter.filterAssets(GRE.store.state, historyMatched);
                }
            },
            clearRendered() {
                const GRE = GithubReleaseEnhancer;
                document.querySelectorAll(`.${GRE.config.CLASS_NAMES.STATUS_TARGET}`).forEach(el => this.clearStatusTarget(el));
                document.querySelector(`.${GRE.config.CLASS_NAMES.DOWNLOAD_CHIP}`)?.remove();
            },
            renderNavIcons(repoHist) {
                const GRE = GithubReleaseEnhancer;
                const CN = GRE.config.CLASS_NAMES;
                const S = GRE.config.SELECTORS;
                const navItems = Array.from(document.querySelectorAll(S.RELEASE_NAV_ITEM));
                const navLinks = Array.from(document.querySelectorAll(S.RELEASE_NAV_LINK));
                const targets = [];
                navItems.forEach(item => {
                    const itemId = item.dataset && item.dataset.itemId ? String(item.dataset.itemId) : '';
                    if (!itemId.startsWith('release-')) return;
                    targets.push({ el: item, tag: itemId.slice('release-'.length) });
                });
                navLinks.forEach(link => {
                    const href = String((link.getAttribute && link.getAttribute('href')) || '');
                    if (!href.startsWith('#release-')) return;
                    let tag = href.slice('#release-'.length);
                    try { tag = decodeURIComponent(tag); } catch (e) { /* 片段非法编码时按原样比对 */ }
                    targets.push({ el: link, tag });
                });
                document.querySelectorAll(`.${CN.STATUS_TARGET}`).forEach(el => this.clearStatusTarget(el));
                if (!repoHist || !repoHist.currentTag) return;
                const currentTag = repoHist.currentTag;
                const visibleTarget = targets.find(({ el, tag }) => tag === currentTag
                    && (!el.getClientRects || el.getClientRects().length > 0));
                if (visibleTarget) {
                    visibleTarget.el.classList.add(CN.STATUS_TARGET);
                    visibleTarget.el.dataset.ghreStatus = 'current';
                    return;
                }
                Array.from(document.querySelectorAll(S.RELEASE_TAG_TITLE_LINK)).forEach(link => {
                    const href = String((link.getAttribute && link.getAttribute('href')) || link.href || '');
                    if (!href) return;
                    let info = null;
                    try { info = GRE.utils.getReleasePathInfo(new URL(href, window.location.href).pathname); } catch (e) { /* href 非法时跳过 */ }
                    if (!info || info.kind !== 'tag' || info.tag !== currentTag) return;
                    link.classList.add(CN.STATUS_TARGET);
                    link.dataset.ghreStatus = 'current';
                });
            },
            clearStatusTarget(el) {
                const CN = GithubReleaseEnhancer.config.CLASS_NAMES;
                el.classList.remove(CN.STATUS_TARGET);
                delete el.dataset.ghreStatus;
            },
            formatDownloadTime(ts) {
                if (!ts || typeof ts !== 'number') return '';
                const d = new Date(ts);
                const pad = (n) => String(n).padStart(2, '0');
                return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
            },
            createBadge(text, className, title) {
                const CN = GithubReleaseEnhancer.config.CLASS_NAMES;
                const options = { className: `${CN.DOWNLOAD_BADGE}${className ? ' ' + className : ''}`, textContent: text };
                if (title) options.title = title;
                return GithubReleaseEnhancer.utils.createElement('span', options);
            },
            renderTagChip(repoHist, historyMatchCount = null) {
                const GRE = GithubReleaseEnhancer;
                const CN = GRE.config.CLASS_NAMES;
                const summary = document.querySelector(GRE.config.SELECTORS.ASSETS_SUMMARY);
                if (!summary) return;
                const info = GRE.utils.getReleasePathInfo();
                if (!info || info.kind !== 'tag') return;
                const tag = info.tag;
                const currentTag = repoHist && repoHist.currentTag;
                summary.querySelector(`.${CN.DOWNLOAD_CHIP}`)?.remove();
                if (!repoHist || !currentTag) return;

                const tagEntries = (Array.isArray(repoHist.entries) ? repoHist.entries : [])
                    .filter(e => e && e.tag === currentTag)
                    .sort((a, b) => b.ts - a.ts);
                const asset = repoHist.currentAsset || (tagEntries[0] || {}).asset || '';
                const useEntry = tagEntries.find(e => !asset || e.asset === asset) || null;
                const timeStr = useEntry ? this.formatDownloadTime(useEntry.ts) : '';
                const isCurrent = tag === currentTag;
                const cmp = isCurrent ? 0 : this.compareVersions(tag, currentTag);
                const rel = isCurrent
                    ? ['currentChipText', CN.DOWNLOAD_BADGE_CURRENT, 'chipDownloadedAt']
                    : (cmp !== null && cmp > 0)
                        ? ['inUseChipPrefix', CN.DOWNLOAD_BADGE_NEWER, 'chipNewerPageTip']
                        : ['inUseChipPrefix', '', 'chipOlderPageTip'];
                const text = `${GRE.utils.getText(rel[0])}${asset ? ' · ' + asset : ''}`;
                const title = timeStr ? GRE.utils.getText(rel[2]).replace('{t}', timeStr) : '';

                const chip = this.createBadge(text, rel[1], title);
                chip.classList.add(CN.DOWNLOAD_CHIP);
                chip.dataset.grneChipText = text;
                chip.dataset.grneChipTip = title || '';
                const onTrigger = (e) => {
                    const historyMatchCount = GRE.core.assetFilter.getHistoryOnlyMatchCount();
                    if (historyMatchCount === 0) return;
                    if (e) { e.preventDefault(); e.stopPropagation(); }
                    GRE.actions.toggleHistoryOnly({ historyMatchCount });
                };
                chip.addEventListener('click', onTrigger);
                chip.addEventListener('keydown', (e) => {
                    if (e && (e.key === 'Enter' || e.key === ' ')) onTrigger(e);
                });
                const filterWrapper = summary.querySelector(`.${CN.FILTER_CONTAINER}`);
                if (filterWrapper) {
                    summary.insertBefore(chip, filterWrapper);
                } else {
                    summary.appendChild(chip);
                }
                GRE.core.assetFilter.applyHistoryOnlyChipState(GRE.store.state, historyMatchCount);
            },
        },

        actions: {
            togglePlatform(platformId) {
                const { state, setState } = GithubReleaseEnhancer.store;
                const newSelectedPlatforms = new Set(state.selectedPlatforms);
                newSelectedPlatforms.has(platformId) ? newSelectedPlatforms.delete(platformId) : newSelectedPlatforms.add(platformId);

                const availableArchsNow = GithubReleaseEnhancer.core.assetFilter
                    .getAvailableArchsForPlatforms(newSelectedPlatforms);

                const newSelectedArchs = new Set(state.selectedArchs);
                for (const selected of newSelectedArchs) {
                    if (!availableArchsNow.has(selected)) {
                        newSelectedArchs.delete(selected);
                    }
                }

                setState({ selectedPlatforms: newSelectedPlatforms, selectedArchs: newSelectedArchs, filtersUserTouched: true });
            },
            toggleArch(archId) {
                const { state, setState } = GithubReleaseEnhancer.store;
                const newSelectedArchs = new Set(state.selectedArchs);
                if (newSelectedArchs.has(archId)) {
                    newSelectedArchs.delete(archId);
                } else {
                    newSelectedArchs.add(archId);
                }
                setState({ selectedArchs: newSelectedArchs, filtersUserTouched: true });
            },
            toggleSupplementaryFilter(filterType) {
                const { setState, state } = GithubReleaseEnhancer.store;
                const spec = findSupplementaryFilter(filterType);
                if (spec) {
                    setState({ [spec.stateKey]: !state[spec.stateKey], filtersUserTouched: true });
                }
            },
            updateAndSaveAllFilters(select) {
                const { state, setState } = GithubReleaseEnhancer.store;
                GithubReleaseEnhancer.actions.exitHistoryOnlyForFiltering();
                if (select) {
                    const newSelectedPlatforms = new Set();
                    GithubReleaseEnhancer.config.PLATFORMS.forEach(platform => {
                        if (state.availableFilters.has(platform.id)) {
                            newSelectedPlatforms.add(platform.id);
                        }
                    });

                    const newSelectedArchs = new Set();
                    state.masterAvailableArchs.forEach(arch => newSelectedArchs.add(arch));

                    const newState = { selectedPlatforms: newSelectedPlatforms, selectedArchs: newSelectedArchs, filtersUserTouched: true };
                    GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.forEach(({ id, stateKey }) => {
                        if (state.availableFilters.has(id)) newState[stateKey] = true;
                    });
                    setState(newState);
                } else {
                    const clearedState = { selectedPlatforms: new Set(), selectedArchs: new Set(), filtersUserTouched: true };
                    GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.forEach(({ stateKey }) => { clearedState[stateKey] = false; });
                    setState(clearedState);
                }
            },
            toggleDropdown() {
                const GRE = GithubReleaseEnhancer;
                const state = GRE.store.state;
                if (state.isDropdownOpen) {
                    GRE.core.assetFilter.closePopup();
                } else {
                    const wrapper = state.filterUIInstance;
                    if (wrapper) {
                        wrapper.classList.add(GRE.config.CLASS_NAMES.PLATFORM_OPTIONS_OPEN);
                        const filterButton = wrapper.querySelector(`.${GRE.config.CLASS_NAMES.FILTER_BUTTON}`);
                        if (filterButton) filterButton.setAttribute('aria-expanded', 'true');
                        GRE.store.setState({ isDropdownOpen: true });
                        GRE.core.assetFilter.refreshHistoryView(GRE.store.state);
                        requestAnimationFrame(() => {
                            const focusTarget = wrapper.querySelectorAll(`${GRE.config.SELECTORS.FIRST_FOCUSABLE_OPTION}, .ghre-history-clear-btn, .ghre-history-restore-btn, .${GRE.config.CLASS_NAMES.POPUP_FILTER_BTN}`);
                            Array.from(focusTarget).find(el => !el.disabled && el.getClientRects().length > 0)?.focus({ preventScroll: true });
                        });
                    }
                }
            },
            toggleHistoryOnly({ historyMatchCount = null } = {}) {
                const GRE = GithubReleaseEnhancer;
                const state = GRE.store.state;
                if (!state.historyOnlyActive) {
                    const matchCount = historyMatchCount === null
                        ? GRE.core.assetFilter.getHistoryOnlyMatchCount()
                        : historyMatchCount;
                    if (matchCount === 0) return;
                }
                const nextActive = !state.historyOnlyActive;
                GRE.store.setState({ historyOnlyActive: nextActive, historyOnlyUserToggled: true, historyViewActive: nextActive });
                if (nextActive) GRE.core.assetFilter.refreshHistoryView(GRE.store.state);
                GRE.core.assetFilter.filterAssets(GRE.store.state);
            },
            openHistoryView() {
                const GRE = GithubReleaseEnhancer;
                const state = GRE.store.state;
                const activate = !state.historyOnlyActive && GRE.core.assetFilter.getHistoryOnlyMatchCount() > 0;
                GRE.store.setState({
                    historyViewActive: true,
                    historyOnlyActive: state.historyOnlyActive || activate,
                    historyOnlyUserToggled: state.historyOnlyUserToggled || activate,
                });
                if (!GRE.store.state.isDropdownOpen) GRE.actions.toggleDropdown();
                GRE.core.assetFilter.refreshHistoryView(GRE.store.state);
                GRE.core.assetFilter.filterAssets(GRE.store.state);
            },
            exitHistoryView() {
                const GRE = GithubReleaseEnhancer;
                GRE.store.setState({ historyViewActive: false });
                if (GRE.store.state.historyOnlyActive) {
                    GRE.actions.toggleHistoryOnly();
                } else {
                    GRE.core.assetFilter.filterAssets(GRE.store.state);
                }
            },
            clearAllFromHistoryView() {
                const GRE = GithubReleaseEnhancer;
                GRE.actions.updateAndSaveAllFilters(false);
                GRE.store.setState({ historyViewActive: true });
                GRE.core.assetFilter.filterAssets(GRE.store.state);
            },
            restoreHistoryFolding() {
                const GRE = GithubReleaseEnhancer;
                GRE.store.setState({
                    historyOnlyActive: true,
                    historyOnlyUserToggled: true,
                    historyViewActive: true,
                });
                GRE.core.assetFilter.refreshHistoryView(GRE.store.state);
                GRE.core.assetFilter.filterAssets(GRE.store.state);
            },
            exitHistoryOnlyForFiltering() {
                const GRE = GithubReleaseEnhancer;
                if (GRE.store.state.historyOnlyActive) GRE.actions.toggleHistoryOnly();
            },
            restoreInitialFilters() {
                const { state, setState } = GithubReleaseEnhancer.store;
                GithubReleaseEnhancer.actions.exitHistoryOnlyForFiltering();
                if (state.initialFilterState) {
                    const clonedInitialState = {
                        ...state.initialFilterState,
                        selectedPlatforms: new Set(state.initialFilterState.selectedPlatforms),
                        selectedArchs: new Set(state.initialFilterState.selectedArchs),
                        filtersUserTouched: true,
                    };
                    setState(clonedInitialState);
                }
            },
            initializeFilterStates() {
                const { state, setState } = GithubReleaseEnhancer.store;
                if (state.isMainReleasesPage) return;
                const defaults = GithubReleaseEnhancer.config.createDefaultFilterState();
                let newFilterState = {};

                if (state.filterMode === 'preferred' && Object.keys(state.preferredFilters).length > 0) {
                    const { preferredFilters } = state;
                    const validatedSelectedPlatforms = new Set();
                    const validatedSelectedArchs = new Set();

                    if (preferredFilters.selectedPlatforms) {
                        for (const platform of preferredFilters.selectedPlatforms) {
                            if (state.availableFilters.has(platform)) {
                                validatedSelectedPlatforms.add(platform);
                            }
                        }
                    }

                    if (preferredFilters.selectedArchs) {
                        for (const arch of preferredFilters.selectedArchs) {
                            if (state.masterAvailableArchs.has(arch)) {
                                validatedSelectedArchs.add(arch);
                            }
                        }
                    }
                    newFilterState = {
                        ...defaults,
                        ...preferredFilters,
                        selectedPlatforms: validatedSelectedPlatforms,
                        selectedArchs: validatedSelectedArchs,
                    };
                } else {
                    const parsedAssets = GithubReleaseEnhancer.core.assetFilter.getParsedAssets();
                    const hasMeaningfulPlatformInfo = parsedAssets.some(p => p.info.platform && p.info.platform !== 'other_os');

                    const selectedPlatforms = new Set();
                    const selectedArchs = new Set();

                    if (state.availableFilters.has(state.currentUserPlatform)) {
                        selectedPlatforms.add(state.currentUserPlatform);
                    }

                    if (selectedPlatforms.has(state.currentUserPlatform)) {
                        const archsAvailableForCurrentUserPlatformAssets = new Set();
                        parsedAssets.filter(asset =>
                            asset.info.platform === state.currentUserPlatform ||
                            (asset.info.platform === null && asset.info.isAgnosticContainer)
                        ).forEach(asset => {
                            if (asset.info.architecture) {
                                archsAvailableForCurrentUserPlatformAssets.add(asset.info.architecture);
                            }
                        });

                        if (archsAvailableForCurrentUserPlatformAssets.has(state.currentUserArchitecture)) {
                            selectedArchs.add(state.currentUserArchitecture);
                        }
                    } else if (!hasMeaningfulPlatformInfo) {
                        if (state.masterAvailableArchs.has(state.currentUserArchitecture)) {
                            selectedArchs.add(state.currentUserArchitecture);
                        }
                    }

                    newFilterState = {
                        ...defaults,
                        selectedPlatforms,
                        selectedArchs,
                        filterMatchLanguage: state.availableFilters.has('language'),
                        filterMatchResolution: state.availableFilters.has('resolution'),
                    };
                }

                const initialSnapshot = {
                    ...newFilterState,
                    selectedPlatforms: new Set(newFilterState.selectedPlatforms),
                    selectedArchs: new Set(newFilterState.selectedArchs)
                };

                const historyOnlyActive = state.historyOnlyUserToggled
                    ? !!state.historyOnlyActive
                    : (!!state.autoHistoryOnly && GithubReleaseEnhancer.core.assetFilter.getHistoryOnlyMatchCount() > 0);

                setState({
                    ...newFilterState,
                    initialFilterState: initialSnapshot,
                    historyOnlyActive,
                    filtersUserTouched: false,
                });
            }
        },

        dispose() {
            if (this._scope) {
                this._scope.dispose();
                this._scope = null;
            }
            this.downloads.hideVersionPrompt();
            this.downloads._endTriggeredDownload();
            const filterContainer = document.querySelector(`.${this.config.CLASS_NAMES.FILTER_CONTAINER}`);
            filterContainer?.closest('summary')?.querySelector(`.${this.config.CLASS_NAMES.SUMMARY_MARKER_ICON}`)?.remove();
            filterContainer?.remove();
            document.querySelector(`.${this.config.CLASS_NAMES.SETTINGS_OVERLAY}`)?.remove();
            document.querySelector(`.${this.config.CLASS_NAMES.CONFIRM_DIALOG}`)?.remove();
            this.assetCache.clear();
        },
        async init() {
            try {
                this.dispose();

                if (!this.utils.isReleasesPage(window.location.pathname)) {
                    return;
                }

                this._scope = createLifecycleScope();
                const scope = this._scope;

                this.store = createStore({
                    ...this.config.createDefaultSettings(),
                    ...this.config.createDefaultFilterState(),
                    isChinese: false,
                    masterAvailableArchs: new Set(),
                    currentUserPlatform: 'unknown',
                    currentUserArchitecture: 'unknown', currentUserLanguage: 'unknown',
                    currentUserResolutionCategory: 'unknown',
                    isMainReleasesPage: false,
                    filterUIInstance: null, settingsOverlayElement: null,
                    isDropdownOpen: false, availableFilters: new Set(),
                    initialFilterState: null, filtersUserTouched: false,
                    historyOnlyActive: false,
                    historyOnlyUserToggled: false,
                    historyViewActive: false,
                });
                const { setState, subscribe } = this.store;
                this.notesCollapser = new ReleaseNotesCollapser();
                scope.add(() => this.notesCollapser.cleanup());

                setState({
                    isChinese: String(navigator.language || navigator.userLanguage || 'en').toLowerCase().includes('zh'),
                });

                this.settings.loadUserSettings();
                this.ui.styles.addGlobalStyles();
                this.utils.checkPageType();

                if (!this.store.state.isMainReleasesPage) {
                    setState({
                        currentUserPlatform: this.utils.getCurrentPlatform(),
                        currentUserArchitecture: this.utils.getCurrentArchitectureSync(),
                        currentUserLanguage: this.utils.getCurrentLanguage(),
                        currentUserResolutionCategory: this.utils.getCurrentResolutionCategory()
                    });
                }

                let prevState = null;

                this._unsubscribe = subscribe((currentState) => {
                    const hasPrev = prevState !== null;
                    const platformsChanged = !hasPrev || !setsEqual(prevState.selectedPlatforms, currentState.selectedPlatforms);
                    const archsChanged = !hasPrev || !setsEqual(prevState.selectedArchs, currentState.selectedArchs);
                    const availabilityChanged = !hasPrev || !setsEqual(prevState.availableFilters, currentState.availableFilters) || !setsEqual(prevState.masterAvailableArchs, currentState.masterAvailableArchs);
                    const supplementaryChanged = !hasPrev
                        || GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.some(({ stateKey }) => prevState[stateKey] !== currentState[stateKey]);
                    const uiContainerChanged = !hasPrev || prevState.filterUIInstance !== currentState.filterUIInstance;
                    const initialFilterChanged = !hasPrev || prevState.initialFilterState !== currentState.initialFilterState;
                    const notesHeightChanged = !hasPrev || prevState.releaseNotesMaxHeight !== currentState.releaseNotesMaxHeight;
                    const userContextChanged = !hasPrev
                        || prevState.currentUserLanguage !== currentState.currentUserLanguage
                        || prevState.currentUserResolutionCategory !== currentState.currentUserResolutionCategory;

                    if (platformsChanged || availabilityChanged || uiContainerChanged) {
                        this.core.assetFilter.updateAllPlatformOptionsVisualState(currentState);
                    }

                    let availableArchsNow = null;
                    if (platformsChanged || archsChanged || availabilityChanged || uiContainerChanged) {
                        availableArchsNow = this.core.assetFilter.getAvailableArchsForPlatforms(currentState.selectedPlatforms);
                        this.core.assetFilter.updateAllArchTagsVisualState(currentState, availableArchsNow);
                    }

                    if (supplementaryChanged || availabilityChanged || uiContainerChanged || userContextChanged) {
                        GithubReleaseEnhancer.config.SUPPLEMENTARY_FILTERS.forEach(({ id, stateKey }) => {
                            this.core.assetFilter.updateSpecificFilterVisualState(id, currentState[stateKey], currentState.filterUIInstance);
                        });
                    }

                    if (platformsChanged || archsChanged || supplementaryChanged || initialFilterChanged || uiContainerChanged) {
                        this.core.assetFilter.updateActionButtons(currentState);
                    }

                    if (availabilityChanged || uiContainerChanged) {
                        this.core.assetFilter.updateAvailabilityMarkers(currentState);
                    }

                    if (hasPrev && notesHeightChanged) {
                        this.ui.styles.addGlobalStyles();
                        this.core.releaseNotes.initializeExpansion();
                    }

                    if (platformsChanged || archsChanged || supplementaryChanged || userContextChanged || availabilityChanged || uiContainerChanged) {
                        this.core.assetFilter.filterAssets(currentState);
                        this.core.assetFilter.updateFilterCounter(currentState, availableArchsNow);
                    }

                    prevState = {
                        ...currentState,
                        selectedPlatforms: new Set(currentState.selectedPlatforms),
                        selectedArchs: new Set(currentState.selectedArchs),
                        availableFilters: new Set(currentState.availableFilters),
                        masterAvailableArchs: new Set(currentState.masterAvailableArchs),
                    };
                });
                scope.add(() => {
                    if (this._unsubscribe) {
                        this._unsubscribe();
                        this._unsubscribe = null;
                    }
                });

                this.core.releaseNotes.initializeExpansion();

                if (!this.store.state.isMainReleasesPage) {
                    this.core.assetFilter.resetHistoryOnlyOverride();
                    this.core.assetFilter.initialize();
                }

                this.page.observer.start();

                const selectorProblems = this.page.collectSelectorProblems();
                if (selectorProblems.length) {
                    const verifyTimer = setTimeout(() => {
                        const stillBroken = this.page.collectSelectorProblems();
                        if (stillBroken.length) this.page.reportSelectorProblems(stillBroken);
                    }, 1200);
                    scope.add(() => clearTimeout(verifyTimer));
                }

                if (!this.store.state.isMainReleasesPage && this.store.state.currentUserArchitecture === 'unknown') {
                    this.utils.getCurrentArchitecture().then((asyncArch) => {
                        if (!asyncArch || asyncArch === 'unknown' || asyncArch === this.store.state.currentUserArchitecture) {
                            return;
                        }
                        if (this.store.state.filtersUserTouched) return;
                        this.store.setState({ currentUserArchitecture: asyncArch });
                        this.actions.initializeFilterStates();
                    }).catch(() => { /* 异步失败不影响已完成的初始化 */ });
                }

                if (!this._isInitialized) {
                    this.settings.registerMenu();
                    this._isInitialized = true;
                }

                this._globalClickHandler = this.core.assetFilter.handleGlobalClick.bind(this.core.assetFilter);
                document.addEventListener('click', this._globalClickHandler);
                scope.add(() => {
                    document.removeEventListener('click', this._globalClickHandler);
                    this._globalClickHandler = null;
                });

                this._globalKeydownHandler = (event) => {
                    if (event.key === 'Escape' && this.store.state.isDropdownOpen) {
                        this.core.assetFilter.closePopup();
                    }
                };
                document.addEventListener('keydown', this._globalKeydownHandler);
                scope.add(() => {
                    document.removeEventListener('keydown', this._globalKeydownHandler);
                    this._globalKeydownHandler = null;
                });

                this._downloadClickHandler = (event) => this.downloads.handleDocumentClick(event);
                document.addEventListener('click', this._downloadClickHandler, true);
                document.addEventListener('auxclick', this._downloadClickHandler, true);
                scope.add(() => {
                    document.removeEventListener('click', this._downloadClickHandler, true);
                    document.removeEventListener('auxclick', this._downloadClickHandler, true);
                    this._downloadClickHandler = null;
                });

                this.downloads.render();

                this._onViewportChanged = () => {
                    this.core.releaseNotes.initializeExpansion();
                    this.downloads.render();
                };
                scope.add(() => {
                    if (this._notesResizeTimer) {
                        clearTimeout(this._notesResizeTimer);
                        this._notesResizeTimer = null;
                    }
                });
                if (typeof ResizeObserver !== 'undefined') {
                    const resizeTarget = document.querySelector(this.config.SELECTORS.MAIN_CONTENT) || document.body;
                    this._notesResizeObserver = new ResizeObserver(() => {
                        if (this._notesResizeTimer) clearTimeout(this._notesResizeTimer);
                        this._notesResizeTimer = setTimeout(() => this._onViewportChanged(), this.config.DEBOUNCE_DELAY);
                    });
                    this._notesResizeObserver.observe(resizeTarget);
                    scope.add(() => {
                        if (this._notesResizeObserver) {
                            this._notesResizeObserver.disconnect();
                            this._notesResizeObserver = null;
                        }
                    });
                } else {
                    this._resizeHandler = () => {
                        if (this._notesResizeTimer) clearTimeout(this._notesResizeTimer);
                        this._notesResizeTimer = setTimeout(() => this._onViewportChanged(), this.config.DEBOUNCE_DELAY);
                    };
                    window.addEventListener('resize', this._resizeHandler);
                    scope.add(() => {
                        if (this._resizeHandler) {
                            window.removeEventListener('resize', this._resizeHandler);
                            this._resizeHandler = null;
                        }
                    });
                }

            } catch (error) {
                console.error(`[GRNE@${location.pathname}] Script initialization error:`, error);
            }
        },
    };

    let bootTimer = null;
    let lastMainRun = { path: '', ts: 0 };
    function scheduleInit(delay = 0) {
        if (bootTimer) clearTimeout(bootTimer);
        bootTimer = setTimeout(() => {
            bootTimer = null;
            GithubReleaseEnhancer.init();
        }, delay);
    }

    function main() {
        if (!GithubReleaseEnhancer.utils.isReleasesPage(window.location.pathname)) {
            GithubReleaseEnhancer.dispose();
            return;
        }
        const now = Date.now();
        if (lastMainRun.path === window.location.pathname && (now - lastMainRun.ts) < 150) {
            return;
        }
        lastMainRun = { path: window.location.pathname, ts: now };
        scheduleInit(30);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => main(), { once: true });
    } else {
        main();
    }

    document.addEventListener('turbo:load', () => main());
    document.addEventListener('turbo:render', () => main());
    window.addEventListener('pageshow', () => main());
    window.addEventListener('popstate', () => main());
})();
