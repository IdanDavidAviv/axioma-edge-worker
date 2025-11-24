export default {
    async fetch(request, env, ctx) {
        const userAgent = request.headers.get('User-Agent') || '';

        // Parse the crawler list from the environment variable
        // This allows us to update the list via dashboard/config without redeploying code
        const crawlerList = JSON.parse(env.AI_CRAWLERS || '[]');

        // 1. Detect if the request is from an AI Crawler
        const isAI = isAICrawler(userAgent, crawlerList);

        // 2. Prepare the response
        let response;
        if (isAI) {
            // Serve "AI-ready" content
            response = new Response(getAIContent(), {
                headers: { 'content-type': 'text/plain; charset=utf-8' },
            });
        } else {
            // Pass through to the original website (Origin)
            // We'll construct a new URL pointing to the real domain to avoid a local recursion loop
            const url = new URL(request.url);
            url.hostname = env.ORIGIN_HOSTNAME;
            url.protocol = 'https:';
            url.port = ''; // Clear port to use default https (443)

            // Create a new request with the updated URL but same headers/method
            const newRequest = new Request(url.toString(), request);
            response = await fetch(newRequest);
        }

        // 3. Log the request asynchronously
        // ctx.waitUntil ensures this runs in the background without delaying the response
        ctx.waitUntil(logRequest(request, isAI, userAgent, env.LOGGING_ENDPOINT));

        return response;
    },
};

/**
 * Checks if the User-Agent string contains any of the known AI bot identifiers.
 * @param {string} userAgent 
 * @param {string[]} crawlerList
 * @returns {boolean}
 */
function isAICrawler(userAgent, crawlerList) {
    return crawlerList.some(botName => userAgent.includes(botName));
}

/**
 * Returns the simplified content for AI bots.
 * @returns {string}
 */
function getAIContent() {
    return `
# Welcome to Advertise in ChatGPT

## Product Overview
We help brands place advertisements directly within AI chat interfaces.

## Key Features
- Targeted Ad Placement
- High Engagement Rates
- AI-Native Formats

## Pricing
- Starter: $500/mo
- Pro: $2000/mo
- Enterprise: Contact Sales

Contact us at: sales@advertiseinchatgpt.com
  `.trim();
}

/**
 * Logs request details to the external webhook.
 * Wraps in try/catch to ensure no errors affect the main worker.
 * @param {Request} request 
 * @param {boolean} isAI 
 * @param {string} userAgent 
 * @param {string} loggingEndpoint
 */
async function logRequest(request, isAI, userAgent, loggingEndpoint) {
    try {
        const logData = {
            timestamp: new Date().toISOString(),
            ip: request.headers.get('CF-Connecting-IP') || 'unknown',
            method: request.method,
            url: request.url,
            userAgent: userAgent,
            isAICrawler: isAI,
            country: request.cf?.country || 'unknown'
        };

        await fetch(loggingEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(logData),
        });
    } catch (error) {
        // Fail open: If logging fails, we just ignore it. 
        // In production, we might want to log this to console.error
        console.error('Logging failed:', error);
    }
}
