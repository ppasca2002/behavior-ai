const MODEL_CANDIDATES = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
  "gemini-4-hydrogen"
];

export async function onRequestPost(context) {
  try {
    const { request, env } = context;
    const { userPrompt, systemInstruction, passcode } = await request.json();

    const serverPasscode = env.ACCESS_PASSCODE;
    if (serverPasscode && passcode !== serverPasscode) {
      return new Response(
        JSON.stringify({ error: "접속 비밀번호가 올바르지 않습니다." }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: "서버에 GEMINI_API_KEY가 설정되지 않았습니다." }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    // 내부 추론(thinking) 시간을 최소화해 1~2초 내 즉시 응답하도록 설정
    const fastPayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 1024,
        thinkingConfig: {
          thinkingBudget: 0
        }
      }
    };

    const fallbackPayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 1024
      }
    };

    let lastStatus = 500;
    let lastErrorMessage = "사용 가능한 Gemini 모델을 찾지 못했습니다.";

    for (const model of MODEL_CANDIDATES) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      let response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fastPayload)
      });

      let data = await response.json();

      // thinkingBudget: 0을 지원하지 않는 모델일 경우 기본 설정으로 즉시 재시도
      if (!response.ok && response.status === 400) {
        response = await fetch(apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(fallbackPayload)
        });
        data = await response.json();
      }

      if (response.ok) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (text) {
          return new Response(
            JSON.stringify({ text, model }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }

      lastStatus = response.status;
      lastErrorMessage = `[${model}] ${data?.error?.message || `오류 (${response.status})`}`;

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
}
