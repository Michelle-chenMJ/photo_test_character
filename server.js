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

// 豆包API配置
const VOLCENGINE_API_BASE = 'https://ark.cn-beijing.volces.com';
const VOLCENGINE_API_KEY = '96e61e3a-4a96-4e89-bbfb-674cb24ded8e';
const MODEL_ENDPOINT = 'ep-20260208164008-jj6ps';

// 工具函数：调用豆包大模型（使用Base64方案）
async function callDoubaoWithImages(filesBufferList) {
  const userPrompt = `
你是一名专业的情感分析师和恋爱顾问。现在用户上传了${filesBufferList.length}张朋友圈截图，这些截图来自TA心仪的对象。

请你仔细分析这些朋友圈内容，包括：
1. 发布的文字内容
2. 配图的风格和内容
3. 整体呈现的生活状态

请从以下维度进行分析：
1. 性格特征（外向/内向、情绪稳定性、开放性等）
2. 兴趣爱好（主要兴趣领域、消费偏好）
3. 生活方式（作息习惯、社交圈层、生活态度）
4. 情感状态（当前情感状态、对恋爱的态度）

最后，请提供具体的恋爱交往建议：
- 推荐的聊天话题
- 约会建议
- 沟通技巧
- 需要注意的事项

请以JSON格式输出分析结果，格式如下：
{
  "summary": "一句话总结这个人的特点",
  "persona": {
    "traits": ["性格关键词1", "性格关键词2", "性格关键词3"],
    "lifestyle": "生活方式描述",
    "interests": ["兴趣1", "兴趣2", "兴趣3"],
    "emotion_tone": "整体情绪基调"
  },
  "love_tendency": {
    "openness": "对恋爱的开放程度",
    "possible_status": "可能的情感状态",
    "expectations": "在亲密关系中看重的点",
    "boundaries": "个人边界和注意事项"
  },
  "suggestions_chat": ["聊天话题建议1", "聊天话题建议2", "聊天话题建议3"],
  "suggestions_date": ["约会建议1", "约会建议2"],
  "warnings": ["需要避免的话题或行为1", "需要避免的话题或行为2"]
}

注意：所有结论要基于图片内容，使用"可能、看起来、倾向于"等表述，避免绝对化判断。
  `.trim();

  // 将图片转为Base64
  const imageContents = filesBufferList.map(buffer => ({
    type: 'input_image',
    image_url: `data:image/jpeg;base64,${buffer.toString('base64')}`
  }));

  // 构建请求体（使用豆包的 /api/v3/responses 接口格式）
  const url = `${VOLCENGINE_API_BASE}/api/v3/responses`;

  const requestBody = {
    model: MODEL_ENDPOINT,
    input: [
      {
        role: 'user',
        content: [
          ...imageContents,
          {
            type: 'input_text',
            text: userPrompt
          }
        ]
      }
    ]
  };

  console.log('调用豆包API，图片数量:', filesBufferList.length);

  const resp = await axios.post(url, requestBody, {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${VOLCENGINE_API_KEY}`
    },
    timeout: 180000 // 180秒超时（3分钟）
  });

  console.log('豆包API响应:', JSON.stringify(resp.data, null, 2));

  // 根据实际返回结构取出结果
  // 豆包API返回格式: output数组中包含reasoning和message
  let text = null;

  if (resp.data?.output && Array.isArray(resp.data.output)) {
    // 找到type为message的输出
    const messageOutput = resp.data.output.find(item => item.type === 'message');
    if (messageOutput && messageOutput.content && Array.isArray(messageOutput.content)) {
      // 找到type为output_text的内容
      const textContent = messageOutput.content.find(item => item.type === 'output_text');
      if (textContent) {
        text = textContent.text;
      }
    }
  }

  if (!text) {
    throw new Error('模型返回内容为空');
  }

  // 解析JSON
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    // 如果解析失败，尝试去掉markdown代码块标记
    const trimmed = text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '');
    parsed = JSON.parse(trimmed);
  }

  return parsed;
}

// 核心接口：上传并分析朋友圈
app.post('/api/analyze-moments', upload.array('images', 20), async (req, res) => {
  try {
    const files = req.files || [];

    if (files.length < 2 || files.length > 20) {
      return res.status(400).json({
        code: 4001,
        message: '图片数量需在 2-20 张之间'
      });
    }

    // 校验大小：不超过10MB即可
    const invalid = files.find((f) => f.size >= 10 * 1024 * 1024);
    if (invalid) {
      return res.status(400).json({
        code: 4002,
        message: '单张图片大小不能超过 10MB'
      });
    }

    // 将 buffer 列表传给调用函数（使用Base64方案）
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

// 静态文件服务
app.use(express.static('.'));

// 简单健康检查
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

