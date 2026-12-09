const MODEL_NAME = "gemini-3-flash-preview";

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

    // Thinking 토큰을 포함해도 문장이 절대 잘리지 않도록 maxOutputTokens를 8192로 확보
    const balancedPayload = {
      contents: [{ parts: [{ text: userPrompt }] }],
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 8192,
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
        maxOutputTokens: 8192
      }
    };

    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${apiKey}`;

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
          JSON.stringify({ text, model: MODEL_NAME }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    const errorMessage = `[${MODEL_NAME}] ${data?.error?.message || `오류 (${response.status})`}`;
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: response.status, headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "서버 처리 중 오류가 발생했습니다." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
