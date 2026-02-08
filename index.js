import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";
import { ChromaClient } from "chromadb";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

const chroma = new ChromaClient({
    path: "http://localhost:8000",
});
const collection = await chroma.getOrCreateCollection({
    name: "docs",
});

async function embed(text) {
    const res = await openai.embeddings.create({
        model: "text-embedding-3-small",
        input: text,
    });
    return res.data[0].embedding;
}

app.post("/chat", async (req, res) => {
    const { question } = req.body;

    // 1️⃣ Embed question
    const queryEmbedding = await embed(question);

    // 2️⃣ Vector search
    const result = await collection.query({
        queryEmbeddings: [queryEmbedding],
        nResults: 3,
    });

    const context = result.documents[0].join("\n");

    // 3️⃣ Build prompt
    const prompt = `
Bạn là trợ lý kỹ thuật.
Chỉ trả lời dựa trên thông tin sau:

${context}

Câu hỏi: ${question}
`;

    // 4️⃣ Call LLM
    const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
    });

    res.json({
        answer: completion.choices[0].message.content,
    });
});

app.listen(3000, () => {
    console.log("🚀 RAG server running on port 3000");
});
