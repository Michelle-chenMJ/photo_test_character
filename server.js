// 简易版后端服务：接收图片并调用豆包（后续可补全真实调用）

const express = require('express');
const multer = require('multer');
const axios = require('axios');

const app = express();
const port = process.env.PORT || 3000;

// 使用内存存储，简单起见，如需落盘可改为 diskStorage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 20,
    fileSize: 10 * 1024 * 1024 // 10MB
  }
});

// 配置占位（请在部署时用真实值替换）
const VOLCENGINE_API_BASE = process.env.VOLCENGINE_API_BASE || 'https://ark.cn-beijing.volces.com'; // 示例
const VOLCENGINE_API_KEY = process.env.VOLCENGINE_API_KEY || 'YOUR_VOLCENGINE_API_KEY';
const MODEL_NAME = 'doubao-seed-1-8-251228';

// 工具函数：调用豆包大模型（这里给出大致结构，具体字段请按官方文档调整）
async function callDoubaoWithImages(filesBufferList) {
  // TODO: 根据你在火山方舟控制台实际使用的接口路径和字段进行调整
  // 这里采用“文本 + 多张图片”的思路，仅作为结构参考。

  const systemPrompt = `
你是一名理性且克制的情感分析师兼恋爱顾问。
现在有一位用户，给你上传了多张某个人的朋友圈截图（类似微信朋友圈）。
你需要：
1. 通过图片中的画面和文字内容，对这个人的性格、生活方式、兴趣爱好、情绪基调做出温和的推断；
2. 推测 Ta 对恋爱的开放程度、可能的边界和在伴侣中的期待（但不要下绝对结论）；
3. 给出如何和 Ta 聊天、找话题、尝试约会的具体建议；
4. 明确指出需要避免的话题和行为。

要求：
- 所有结论必须基于图片中的线索，可以适度联想，但要使用“可能、看起来、倾向于、无法确定”等表述，避免绝对化。
- 不鼓励任何违法、骚扰、操控、PUA 等行为。
- 避免输出敏感内容（政治、仇恨、自残等）。
- 用简体中文回答。
- 严格按照我稍后给出的 JSON 格式输出，不要添加多余说明。
  `.trim();

  const userPrompt = `
下面是多张朋友圈截图，请你根据这些截图，对这个人进行分析，并按以下 JSON 结构输出：

{
  "summary": "一句话总结",
  "persona": {
    "traits": ["性格关键词1", "性格关键词2"],
    "lifestyle": "生活方式、工作学习状态、社交频率等",
    "interests": ["兴趣1", "兴趣2"],
    "emotion_tone": "整体情绪基调"
  },
  "love_tendency": {
    "openness": "对恋爱是否开放（注意不要绝对化）",
    "possible_status": "可能是否有稳定伴侣（用模糊表达）",
    "expectations": "Ta 可能在亲密关系中看重的点",
    "boundaries": "个人边界、可能不喜欢的相处方式"
  },
  "suggestions_chat": [
    "聊天和找话题的建议1",
    "聊天和找话题的建议2"
  ],
  "suggestions_date": [
    "约会或线下见面场景建议1",
    "约会或线下见面场景建议2"
  ],
  "warnings": [
    "需要避免的话题或行为1",
    "需要避免的话题或行为2"
  ]
}

请你：
- 认真阅读并理解所有截图内容后再回答；
- 保证返回内容是合法的 JSON，字段名和结构要与上面完全一致；
- 不要在 JSON 外输出任何多余文字。
  `.trim();

  // 不同接入方式差异较大，这里只提供一个“伪结构”，你需要按文档具体对接：
  // https://www.volcengine.com/docs/82379/2123228?lang=zh

  // 假设存在一个 /api/v3/chat/completions 风格的接口，支持多模态（仅示意）
  const url = `${VOLCENGINE_API_BASE}/api/v3/chat/completions`;

  // 这里仅演示 messages 结构，images 的具体传法需要按官方文档调整：
  const messages = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: [
        { type: 'text', text: userPrompt },
        // 图片内容占位（实际应根据火山方舟要求传 image_url 或 image 字段）
        ...filesBufferList.map(() => ({
          type: 'image_url',
          image_url: { url: 'https://your-image-url-placeholder.example.com' }
        }))
      ]
    }
  ];

  const resp = await axios.post(
    url,
    {
      model: MODEL_NAME,
      messages,
      temperature: 0.6,
      max_tokens: 800
    },
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${VOLCENGINE_API_KEY}`
      },
      timeout: 20000
    }
  );

  // 根据实际返回结构取出结果，这里假设是 choices[0].message.content
  const text = resp.data?.choices?.[0]?.message?.content;

  if (!text) {
    throw new Error('模型返回内容为空');
  }

  // 要求模型返回的是 JSON 字符串，直接 parse
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    // 如果解析失败，可以做一点点宽容处理，比如去掉包裹的 ```json ```（如有）
    const trimmed = text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '');
    parsed = JSON.parse(trimmed);
  }

  return parsed;
}

// 核心接口：上传并分析朋友圈
app.post('/api/analyze-moments', upload.array('images', 20), async (req, res) => {
  try {
    const files = req.files || [];

    if (files.length < 5 || files.length > 20) {
      return res.status(400).json({
        code: 4001,
        message: '图片数量需在 5-20 张之间'
      });
    }

    // 校验大小：1MB < size < 10MB
    const invalid = files.find(
      (f) => f.size <= 1 * 1024 * 1024 || f.size >= 10 * 1024 * 1024
    );
    if (invalid) {
      return res.status(400).json({
        code: 4002,
        message: '单张图片大小需在 1MB-10MB 之间'
      });
    }

    // 简化起见，这里暂时直接将 buffer 列表传给调用函数，
    // 实际实现中，你可能需要先上传到对象存储，再把 URL 传给豆包。
    const buffers = files.map((f) => f.buffer);

    // 调用豆包大模型
    const aiResult = await callDoubaoWithImages(buffers);

    return res.json({
      code: 0,
      message: 'ok',
      data: aiResult
    });
  } catch (err) {
    console.error('analyze-moments error:', err);
    return res.status(500).json({
      code: 5001,
      message: 'AI 分析失败，请稍后重试'
    });
  }
});

// 简单健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

