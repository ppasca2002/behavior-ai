const MODEL_CANDIDATES = [
  // 1순위: 표준 Gemini 모델 (총 100건 / 분당 5회)
  "gemini-4-hydrogen",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
  "gemini-robotics-er-2-preview",
  // 2순위: 대용량 무료 Flash Lite 모델 (총 1,000건 / 분당 15회)
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite"
];

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  try {
    const { userPrompt, systemInstruction, passcode } = await req.json();

    // 1. 동료 교사 공용 비밀번호 검증 (Netlify 환경변수 ACCESS_PASSCODE 사용)
    const serverPasscode = process.env.ACCESS_PASSCODE;
    if (serverPasscode && passcode !== serverPasscode) {
      return new Response(
        JSON.stringify({ error: "접속 비밀번호가 올바르지 않습니다." }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    // 2. Netlify 환경변수에서 Gemini API 키 불러오기
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "서버에 GEMINI_API_KEY가 설정되지 않았습니다." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const basePayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 2048,
        thinkingConfig: {
          thinkingBudget: 0
        }
      }
    };

    let lastStatus = 500;
    let lastErrorMessage = "사용 가능한 Gemini 모델을 찾지 못했습니다.";

    // 3. 표준 모델(100건) -> 무료 대용량 Lite 모델(1,000건) 순차 폴백
    for (const model of MODEL_CANDIDATES) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      let response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(basePayload)
      });

      let data = await response.json();

      // 일부 모델이 thinkingConfig를 지원하지 않는 경우 해당 옵션만 제거 후 재시도
      if (!response.ok && response.status === 400 && JSON.stringify(data).includes("thinking")) {
        const retryPayload = {
          ...basePayload,
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 2048
          }
        };
        response = await fetch(apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(retryPayload)
        });
        data = await response.json();
      }

      if (response.ok) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        return new Response(
          JSON.stringify({ text, model }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      lastStatus = response.status;
      lastErrorMessage = data?.error?.message || `Gemini API 오류 (${response.status})`;

      // API 키 자체 오류(401/403)인 경우에만 즉시 중단, 나머지(429, 404, 400, 503)는 다음 모델로 전환
      if (response.status === 401 || response.status === 403) {
        break;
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
