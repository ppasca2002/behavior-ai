const MODEL_CANDIDATES = [
  // 1순위: 문장력과 표현력이 풍부한 표준 Flash 모델
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  // 2순위: 표준 모델 한도 초과 시 대용량 백업
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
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

    // 속도와 문장 분량(200~300자 이상) 균형을 맞춘 설정
    const balancedPayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 2048,
        thinkingConfig: {
          thinkingBudget: 512
        }
      }
    };

    const fallbackPayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 2048
      }
    };

    let lastStatus = 500;
    let lastErrorMessage = "사용 가능한 Gemini 모델을 찾지 못했습니다.";

    for (const model of MODEL_CANDIDATES) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

      let response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(balancedPayload)
      });

      let data = await response.json();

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
