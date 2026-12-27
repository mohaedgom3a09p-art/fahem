const MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const ATTEMPT_TIMEOUT_MS = 30000;
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_CHARS = 60000;

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const permit = allowed.includes(origin) ? origin : allowed[0] || "*";
  return {
    "Access-Control-Allow-Origin": permit,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body, status, request, env) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders(request, env) },
  });
}

function buildPrompt(kind, payload) {
  if (kind === "explain") {
    return [
      {
        role: "user",
        parts: [
          {
            text: [
              "انت مدرس مصري بسيط بيشرح لطالب في كلية تكنولوجيا المعلومات.",
              "هتلاقي تحت نص محاضرة. اشرحها بالعربي المصري المبسط، بنفس الترتيب:",
              "1. الفكرة الأساسية في سطرين.",
              "2. المفاهيم المهمة، كل مفهوم في نقطة قصيرة مع مثال لو ينفع.",
              "3. حاجة سهلة يتلخبط فيها الطلبة في الموضوع ده.",
              "4. مثال من الحياة أو من الكود لو الموضوع تقني.",
              "ماتألفش معلومات مش موجودة في النص. لو النص ناقص، قول إنه ناقص.",
              "",
              "نص المحاضرة:",
              payload.text,
            ].join("\n"),
          },
        ],
      },
    ];
  }
  if (kind === "questions") {
    const count = Math.min(12, Math.max(3, Number(payload.count) || 8));
    return [
      {
        role: "user",
        parts: [
          {
            text: [
              `اعمل ${count} أسئلة على المحتوى ده بالظبط، بالعربي المصري المبسط.`,
              "خليط: نصهم اختيار من متعدد (4 اختيارات) ونصهم سؤال مقالي قصير.",
              "كل سؤال لازم إجابته تكون موجودة في النص، وماتسألش عن حاجة بره النص.",
              "رد بـ JSON فقط بالشكل ده:",
              '{"questions":[{"id":1,"type":"mcq","question":"...","options":["أ","ب","ج","د"],"answer":"الإجابة الصح","why":"ليه دي الصح في سطر"}]}',
              'للأسئلة المقالية: {"id":5,"type":"short","question":"...","answer":"الإجابة النموذجية في سطرين","why":"النقطة اللي لازم تكون موجودة"}',
              "",
              "نص المحاضرة:",
              payload.text,
            ].join("\n"),
          },
        ],
      },
    ];
  }
  if (kind === "polish") {
    const summary = (payload.summary || []).slice(0, 20).map((line) => String(line).slice(0, 400));
    const terms = (payload.terms || []).slice(0, 20).map((term) => String(term).slice(0, 60));
    return [
      {
        role: "user",
        parts: [
          {
            text: [
              "دي ملاحظات محاضرة اتجمعت من تسجيل، ومعاها أهم المصطلحات.",
              "رتّبها في ملخص منظم بالعربي المصري المبسط: من 4 لـ 7 نقط، كل نقطة سطر واحد قصير.",
              "ابدأ كل نقطة بـ - وابدأها بالفكرة مش بكلمة عامة زي (المحاضرة بتتكلم عن).",
              "ماتضيفش أي معلومة مش موجودة في النقط اللي تحت.",
              "رد بـ JSON فقط: {\"summary\": \"- ...\\n- ...\"}",
              "",
              "الملاحظات:",
              summary.join("\n"),
              "",
              "المصطلحات:",
              terms.join(" · "),
            ].join("\n"),
          },
        ],
      },
    ];
  }

  const answers = payload.answers || [];
  return [
    {
      role: "user",
      parts: [
        {
          text: [
            "انت بتصحح إجابات طالب على أسئلة على محاضرة.",
            "لكل سؤال: قول صح ولا غلط، ودرجة من 0 لـ 10، واشرح في سطر ليه.",
            "لو الإجابة ناقصة، قول بالظبط إيه اللي ناقص، ولو غلط قول الإجابة الصح.",
            "في الآخر: أهم 3 حاجات الطالب محتاج يراجعها، في صيغة نقاط.",
            "رد بـ JSON فقط بالشكل ده:",
            '{"results":[{"id":1,"verdict":"صح","score":10,"feedback":"..."}],"score":75,"review":["...","..."]}',
            "",
            "الأسئلة والإجابات النموذجية:",
            JSON.stringify(payload.questions || []),
            "",
            "إجابات الطالب:",
            JSON.stringify(answers),
            "",
            "نص المحاضرة (للسياق):",
            String(payload.text || "").slice(0, 20000),
          ].join("\n"),
        },
      ],
    },
  ];
}

async function callModel(env, model, contents, wantsJson) {
  const body = {
    contents,
    generationConfig: {
      temperature: wantsJson ? 0.4 : 0.7,
      maxOutputTokens: wantsJson ? 2048 : 4096,
    },
  };
  if (wantsJson) body.generationConfig.responseMimeType = "application/json";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(`${ENDPOINT}/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    return { ok: false, status: 504, detail: "timed out after 30s" };
  }
  clearTimeout(timer);

  if (!response.ok) {
    const detail = await response.text();
    return { ok: false, status: response.status, detail: detail.slice(0, 400) };
  }

  const data = await response.json();
  const candidate = (data.candidates || [])[0] || {};
  const parts = (candidate.content && candidate.content.parts) || [];
  const text = parts.map((part) => part.text || "").join("").trim();
  if (!text) return { ok: false, status: 502, detail: "empty response" };
  return { ok: true, text, model };
}

async function askGemini(env, contents, wantsJson) {
  const attempts = [];
  for (const model of MODELS) {
    const result = await callModel(env, model, contents, wantsJson);
    if (result.ok) return { ...result, attempts };
    attempts.push({ model, status: result.status });
    if (result.status !== 429 && result.status !== 503 && result.status !== 500 && result.status !== 502 && result.status !== 504) {
      return { ok: false, status: result.status, detail: result.detail, attempts };
    }
  }
  return { ok: false, status: 503, detail: "every model is busy right now", attempts };
}

function parseJson(text) {
  const cleaned = String(text)
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch (inner) {
        return null;
      }
    }
    return null;
  }
}

async function handle(request, env, kind) {
  let payload = {};
  try {
    payload = await request.json();
  } catch (error) {
    return json({ error: "المحتوى لازم يكون JSON" }, 400, request, env);
  }

  if (kind === "polish") {
    if (!Array.isArray(payload.summary) || payload.summary.length === 0) {
      return json({ error: "مفيش ملخص يتحسن" }, 400, request, env);
    }
  } else if (kind === "grade") {
    if (!Array.isArray(payload.answers) || payload.answers.length === 0) {
      return json({ error: "مفيش إجابات تتصحح" }, 400, request, env);
    }
  } else {
    const text = String(payload.text || "").trim();
    if (text.length < 40) return json({ error: "النص قصير جداً، ارفع محاضرة فيها محتوى" }, 400, request, env);
    if (text.length > MAX_CHARS) return json({ error: "النص كبير جداً، ارفع جزء منه" }, 400, request, env);
    payload.text = text;
  }

  const wantsJson = kind !== "explain";
  const result = await askGemini(env, buildPrompt(kind, payload), wantsJson);
  if (!result.ok) {
    return json({ error: "الموديل مشغول دلوقتي، جرّب تاني بعد شوية", attempts: result.attempts }, result.status, request, env);
  }

  if (!wantsJson) return json({ explanation: result.text, model: result.model }, 200, request, env);


  const parsed = parseJson(result.text);
  if (!parsed) return json({ error: "الرد مش مفهوم، جرّب تاني", model: result.model }, 502, request, env);
  return json({ ...parsed, model: result.model }, 200, request, env);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "fahem", models: MODELS, key: Boolean(env.GEMINI_API_KEY) }, 200, request, env);
    }

    if (request.method !== "POST") {
      return json({ error: "POST only" }, 405, request, env);
    }

    if (!env.GEMINI_API_KEY) {
      return json({ error: "المفتاح مش متظبط على السيرفر" }, 500, request, env);
    }

    if (url.pathname === "/api/explain") return handle(request, env, "explain");
    if (url.pathname === "/api/questions") return handle(request, env, "questions");
    if (url.pathname === "/api/grade") return handle(request, env, "grade");
    if (url.pathname === "/api/polish") return handle(request, env, "polish");

    return json({ error: "not found" }, 404, request, env);
  },
};
