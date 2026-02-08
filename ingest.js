// import { ChromaClient } from "chromadb";
// import OpenAI from "openai";
// import dotenv from "dotenv";

// dotenv.config();

// const openai = new OpenAI({
//     apiKey: process.env.OPENAI_API_KEY,
// });

// const chroma = new ChromaClient();
// const collection = await chroma.getOrCreateCollection({
//     name: "docs",
// });

// async function embed(text) {
//     const res = await openai.embeddings.create({
//         model: "text-embedding-3-small",
//         input: text,
//     });
//     return res.data[0].embedding;
// }

// const documents = [
//     "Docker là nền tảng để chạy ứng dụng bằng container.",
//     "Để cài Docker trên Ubuntu, dùng apt-get.",
//     "Docker Compose dùng để chạy nhiều container cùng lúc.",
// ];

// for (let i = 0; i < documents.length; i++) {
//     const vector = await embed(documents[i]);
//     await collection.add({
//         ids: [`doc-${i}`],
//         documents: [documents[i]],
//         embeddings: [vector],
//     });
//     await new Promise((r) => setTimeout(r, 500)); // delay 0.5s
// }

// console.log("✅ Ingest completed");

// ingest-safe.js
import { ChromaClient } from "chromadb";
import OpenAI from "openai";
import dotenv from "dotenv";

dotenv.config();

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

const chroma = new ChromaClient();
const collection = await chroma.getOrCreateCollection({
    name: "docs",
});

// ===================== CONFIG ====================
const MODEL = "text-embedding-3-small";
const MAX_RETRIES = 5;
const BASE_DELAY_MS = 12000; // 12 giây giữa mỗi request - an toàn cho free tier
const MAX_DELAY_MS = 60000; // cap tối đa 60 giây

// Exponential backoff + jitter
function getDelayMs(attempt) {
    // 2^attempt * base + random jitter
    const exponential = BASE_DELAY_MS * Math.pow(2, attempt);
    const jitter = Math.random() * 2000; // ±2 giây ngẫu nhiên
    return Math.min(exponential + jitter, MAX_DELAY_MS);
}

// Retry wrapper với exponential backoff
async function withRetry(fn, maxRetries = MAX_RETRIES) {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            if (
                error?.status !== 429 &&
                error?.code !== "rate_limit_exceeded"
            ) {
                throw error; // Không phải rate limit → throw luôn
            }

            if (attempt === maxRetries) {
                console.error(
                    `❌ Max retries (${maxRetries}) reached. Giving up.`,
                );
                throw error;
            }

            const delay = getDelayMs(attempt);
            console.warn(
                `Rate limit hit (429). Retry ${attempt + 1}/${maxRetries} after ${Math.round(delay / 1000)}s...`,
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
}

async function embed(text) {
    return withRetry(async () => {
        const res = await openai.embeddings.create({
            model: MODEL,
            input: text,
        });
        return res.data[0].embedding;
    });
}

// ===================== DOCUMENTS ====================
const documents = [
    "Docker là nền tảng để chạy ứng dụng bằng container.",
    "Để cài Docker trên Ubuntu, dùng apt-get.",
    "Docker Compose dùng để chạy nhiều container cùng lúc.",
    // Thêm nhiều document hơn ở đây cũng được, code sẽ tự xử lý chậm rãi
    // "Ví dụ document dài thứ 4...",
    // "Document thứ 5...",
];

async function main() {
    console.log(
        `🚀 Starting ingestion | ${documents.length} documents | Model: ${MODEL}`,
    );

    for (let i = 0; i < documents.length; i++) {
        const doc = documents[i];
        const id = `doc-${i}`;

        console.log(
            `[${i + 1}/${documents.length}] Processing: ${doc.substring(0, 60)}...`,
        );

        try {
            const vector = await embed(doc);

            await collection.add({
                ids: [id],
                documents: [doc],
                embeddings: [vector],
            });

            console.log(`   → Added ${id} successfully`);

            // Delay giữa các document để tránh 429 (rất quan trọng với free tier)
            if (i < documents.length - 1) {
                const interDelay = BASE_DELAY_MS + Math.random() * 3000; // 12-15 giây
                console.log(
                    `   Waiting ${Math.round(interDelay / 1000)}s before next...`,
                );
                await new Promise((r) => setTimeout(r, interDelay));
            }
        } catch (err) {
            console.error(`   ❌ Failed to ingest ${id}:`, err.message || err);
            // Bạn có thể continue hoặc break tùy ý
        }
    }

    console.log("🎉 Ingest completed successfully!");
}

main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});
