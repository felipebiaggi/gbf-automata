define('util/od', ["jquery"], function($) {
    // Core configuration - Sets up basic parameters for the anti-cheat system
    const window = this;
    const REPORT_DELAY = 3011;  // Delay between detection and report submission (in ms)
    const AJAX_CONFIG = {
        contentType: "application/json",
        dataType: "json",
        type: "POST"
    };

    // Anti-cheat detection state tracking variables
    let reportInProgress = 0;      // Flag to prevent multiple simultaneous reports
    let detectionCounts = {};      // Tracks number of detections for each type
    let lastTapTime = Date.now(); // Timestamp of last tap event
    let rapidTapCount = 0;        // Counter for rapid tap detection

    /**
     * Sends detection reports to the server
     * @param {string} endpoint - The server endpoint to send the report to ('query' for this module)
     * @param {Object} data - The detection data to send
     * 
     * Formats and sends AJAX requests to report detected cheating behavior
     * Includes user ID and formats URL based on game's base URI
     * This module uses the 'od' path prefix for reports
     */
    function sendReport(endpoint, data) {
        endpoint = endpoint || '';
        data = data || {};
        data.u = window.Game.userId;

        const url = 'od/' + endpoint;
        AJAX_CONFIG.data = window.JSON.stringify(data);
        AJAX_CONFIG.url = window.Game.baseUri + url;
        
        $.ajax(AJAX_CONFIG);
    }

    /**
     * Queues detection events and manages report throttling
     * @param {number} detectionCode - Unique identifier for the type of cheat detected
     * 
     * Implements a throttling mechanism to prevent spam:
     * - Tracks count of each detection type
     * - Only allows one report to be in progress at a time
     * - Uses setTimeout to space out reports by REPORT_DELAY ms
     */
    function queueDetection(detectionCode) {
        detectionCounts[detectionCode] = (detectionCounts[detectionCode] || 0) + 1;

        if (!reportInProgress) {
            reportInProgress = 1;
            const reportData = {
                c: detectionCounts,
                g: 0
            };

            setTimeout(function() {
                sendReport('query', reportData);
                reportInProgress = 0;
            }, REPORT_DELAY);
        }
    }

    /**
     * Sets up continuous monitoring for suspicious behavior
     * @param {number} detectionCode - Code identifying the type of cheat being monitored
     * @param {number} initialDelay - Initial delay between checks (ms)
     * @param {number} incrementDelay - Amount to increase delay by after each check
     * @param {Function} checkFunction - Function that returns true if cheating is detected
     * 
     * Creates a recursive monitoring system that:
     * - Periodically checks for specific cheating behavior
     * - Increases check interval over time (except for debug mode checks)
     * - Reports detected violations via queueDetection
     */
    function monitorBehavior(detectionCode, initialDelay, incrementDelay, checkFunction) {
        const monitor = function() {
            if (checkFunction()) {
                queueDetection(detectionCode);
            } else {
                if (detectionCode !== 4001) {  // Don't increment delay for debug mode checks
                    initialDelay += incrementDelay;
                }
                setTimeout(monitor, initialDelay);
            }
        };
        setTimeout(monitor, initialDelay);
    }

    /**
     * Detects suspicious rapid tapping behavior
     * @param {Event} event - The tap/click/touch event to check
     * @returns {boolean} True if suspicious tapping is detected
     * 
     * Implements logic to detect:
     * - Rapid successive taps
     * - Automated/scripted clicking
     * - Resets counter for legitimate quick taps with position changes
     * Uses a 5011ms window for tap timing checks
     */
    function checkRapidTap(event) {
        if (event.type === 'tap') {
            if ((event.x || event.y) && Date.now() - lastTapTime < 5011) {
                rapidTapCount = 0;  // Reset count for legitimate quick taps with position changes
            } else {
                rapidTapCount += 1;
            }
            return rapidTapCount > 3;
        }
        lastTapTime = Date.now();
        return false;
    }

    // Initialize tap detection event listeners
    const wrapper = $('#wrapper');
    const tapEvents = 'mousedown mouseup touchstart touchend tap';
    
    /**
     * Event handler for tap detection
     * Monitors for rapid tapping and removes listener if cheating detected
     * Uses detection code 1001 for rapid tap violations
     */
    function tapHandler(event) {
        if (checkRapidTap(event)) {
            wrapper.off(tapEvents, tapHandler);
            queueDetection(1001);
        }
    }
    wrapper.on(tapEvents, tapHandler);

    // FPS manipulation detection
    // Checks if game FPS has been modified above normal limits (>35 FPS)
    monitorBehavior(7001, 5011, 10111, function() {
        return window.createjs && 
               window.createjs.Ticker && 
               window.createjs.Ticker.getFPS && 
               window.createjs.Ticker.getFPS() > 35;
    });

    // Ticker interval manipulation detection
    // Detects attempts to modify the game's timing system
    // Tests if FPS remains unchanged when interval is modified (indicating tampering)
    monitorBehavior(7002, 5011, 10111, function() {
        if (window.createjs?.Ticker?.getFPS && 
            window.createjs.Ticker.getInterval && 
            window.createjs.Ticker.setInterval) {
            const originalFPS = window.createjs.Ticker.getFPS();
            const originalInterval = window.createjs.Ticker.getInterval();
            
            window.createjs.Ticker.setInterval(originalInterval + 100);
            const manipulated = window.createjs.Ticker.getFPS() == originalFPS;
            window.createjs.Ticker.setInterval(originalInterval);
            
            return manipulated;
        }
    });

    // Chrome extension detection
    // Looks for specific known cheat extension signatures
    const extensionSelector = 'script[src^="chrome-extension://fgpokpknehglcioijejfeebigdnbnokg"],link[href^="chrome-extension://fgpokpknehglcioijejfeebigdnbnokg"]';
    monitorBehavior(8001, 10111, 60101, function() {
        return $(extensionSelector).length;
    });

    // Various cheat tool detections
    // Defines selectors for known cheat tool signatures
    const selectors = {
        marketTools: '[id^=mkt_],[class^=mkt_]',        // Market manipulation tools
        gbfTool: '[id^=gbfTool]',                       // General GBF cheat tools
        gfeScript: 'script[id^=gfe_]',                  // GBF enhancer scripts
        guraburu: '[id^=guraburu]',                     // Guraburu cheats
        tkeScript: 'script[id^=tke_]',                  // TKE cheat scripts
        bossMode: 'input[id*=boss_mode_1]',            // Boss fight cheats
        tempSmall: 'input[id*=temporary_small]'        // Temporary modification tools
    };

    // Set up monitoring for each type of cheat tool
    monitorBehavior(8002, 10111, 60101, () => $(selectors.marketTools).length);
    monitorBehavior(9001, 5011, 20011, () => $(selectors.gbfTool).length);
    monitorBehavior(9002, 50101, 60101, () => $(selectors.gfeScript).length);
    monitorBehavior(9003, 5011, 20011, () => $(selectors.guraburu).length);
    monitorBehavior(9004, 50101, 60101, () => $(selectors.tkeScript).length);
    monitorBehavior(9005, 5011, 20011, () => $(selectors.bossMode).length);
    monitorBehavior(9005, 5011, 20011, () => $(selectors.tempSmall).length);

    // Ajax hook detection
    // Monitors for common Ajax interception techniques
    monitorBehavior(10102, 5011, 20011, function() {
        return window.hookAjax || window.unHookAjax || window._ahrealxhr;
    });

    // XMLHttpRequest manipulation detection
    // Checks if the native XMLHttpRequest has been modified
    const originalXHRLength = (window.XMLHttpRequest + "").length;
    monitorBehavior(2002, 5011, 20011, function() {
        return originalXHRLength !== (window.XMLHttpRequest + "").length;
    });

    // Raid page motion module detection
    // Special detection for raid page tampering
    const currentHash = location.hash;
    const RAID_PATHS = ['#raid/', '#raid_multi/'];
    if (RAID_PATHS.some(path => currentHash.indexOf(path) !== -1)) {
        window.require(['lib/raid/motion'], function(motionModule) {
            const originalWaitLength = (motionModule.mWaitAll + "").length;
            monitorBehavior(2003, 5011, 20011, function() {
                return originalWaitLength !== (motionModule.mWaitAll + "").length;
            });
        });
    }

    // Debug mode detection
    // Checks if game is running in debug mode
    const currentPageHash = window.location.hash.split('/')[0];
    monitorBehavior(4001, 5011, 0, function() {
        return currentPageHash !== 'debug';
    });
}); 