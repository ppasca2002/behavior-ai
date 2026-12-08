const MODEL_CANDIDATES = [
  // 검증된 고속 모델 우선 배치 (총 1,080건 무료)
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen"
];

async function callGemini(apiUrl, payload, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await response.json();
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const startTime = Date.now();

  try {
    const { userPrompt, systemInstruction, passcode } = await req.json();

    // 1. 동료 교사 공용 비밀번호 검증
    const serverPasscode = process.env.ACCESS_PASSCODE;
    if (serverPasscode && passcode !== serverPasscode) {
      return new Response(
        JSON.stringify({ error: "접속 비밀번호가 올바르지 않습니다." }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    // 2. Gemini API 키 확인
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "서버에 GEMINI_API_KEY가 설정되지 않았습니다." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    // 콘솔에서 4.62초 만에 정상 동작이 검증된 순수 표준 페이로드
    const cleanPayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 2048
      }
    };

    let lastStatus = 500;
    let lastErrorMessage = "사용 가능한 Gemini 모델을 찾지 못했습니다.";

    for (const model of MODEL_CANDIDATES) {
      const elapsed = Date.now() - startTime;
      // Netlify 10초 타임아웃 방어: 8.5초 이상 경과 시 중단
      if (elapsed > 8500) {
        break;
      }

      // 남은 시간 안에서 최대 6.5초까지 허용
      const timeoutMs = Math.min(6500, 9200 - elapsed);
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      try {
        const result = await callGemini(apiUrl, cleanPayload, timeoutMs);

        if (result.ok) {
          const text = result.data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (text) {
            return new Response(
              JSON.stringify({ text, model }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
        }

        lastStatus = result.status;
        lastErrorMessage = `[${model}] ${result.data?.error?.message || `오류 (${result.status})`}`;

        if (result.status === 401 || result.status === 403) {
          break;
        }
      } catch (e) {
        lastErrorMessage = `[${model}] 응답 지연으로 다음 모델로 전환`;
      }
    }

    return new Response(
      JSON.stringify({ error: lastErrorMessage }),
      { status: lastStatus, headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "서버 처리 중 오류가 발생했습니다." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
