// 无状态的 Open-Meteo 假服务：响应只由请求坐标决定，所有沙箱可并行共享。
import { createServer } from "node:http";
import ports from "./ports.json" with { type: "json" };

const places = new Map([
  ["晴天市", { latitude: 10, longitude: 100 }],
  ["雪夜城", { latitude: 40, longitude: 100 }],
  ["故障城", { latitude: 66.6, longitude: 66.6 }],
]);

const scenes = new Map([
  [
    "10.0,100.0",
    {
      temperature: 22,
      apparent: 21,
      humidity: 45,
      code: 0,
      text: "clear",
      wind: 8,
      isDay: 1,
    },
  ],
  [
    "40.0,100.0",
    {
      temperature: -2,
      apparent: -6,
      humidity: 80,
      code: 73,
      text: "snow",
      wind: 12,
      isDay: 0,
    },
  ],
  [
    "31.2,121.5",
    {
      temperature: 8.5,
      apparent: 6.25,
      humidity: 72,
      code: 61,
      text: "rain",
      wind: 12.4,
      isDay: 1,
    },
  ],
  [
    "80.0,80.0",
    {
      temperature: 17,
      apparent: 16,
      humidity: 96,
      code: 82,
      text: "rain",
      wind: 32,
      isDay: 1,
    },
  ],
  [
    "45.0,45.0",
    {
      temperature: 15,
      apparent: 14,
      humidity: 52,
      code: 0,
      text: "clear",
      wind: 5,
      isDay: 0,
    },
  ],
  [
    "50.0,50.0",
    {
      temperature: 18,
      apparent: 18,
      humidity: 88,
      code: 95,
      text: "thunderstorm",
      wind: 26,
      isDay: 1,
    },
  ],
  [
    "60.0,60.0",
    {
      temperature: 12,
      apparent: 12,
      humidity: 94,
      code: 45,
      text: "fog",
      wind: 3,
      isDay: 1,
    },
  ],
]);

function json(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (url.pathname === "/healthz") {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ok");
    return;
  }

  if (url.pathname === "/v1/search") {
    const name = url.searchParams.get("name") ?? "";
    const place = places.get(name) ?? { latitude: 20, longitude: 100 };
    json(response, 200, {
      results: [{ ...place, name, country: "测试国" }],
    });
    return;
  }

  if (url.pathname === "/v1/forecast") {
    const latitude = Number(url.searchParams.get("latitude"));
    const longitude = Number(url.searchParams.get("longitude"));
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      json(response, 400, { error: true });
      return;
    }
    const key = `${latitude.toFixed(1)},${longitude.toFixed(1)}`;
    if (key === "66.6,66.6") {
      json(response, 503, { error: true, reason: "fixture outage" });
      return;
    }
    const scene = scenes.get(key) ?? {
      temperature: 16,
      apparent: 15,
      humidity: 60,
      code: 2,
      text: "cloudy",
      wind: 9,
      isDay: 1,
    };
    json(response, 200, {
      current: {
        time: 1767223200,
        temperature_2m: scene.temperature,
        apparent_temperature: scene.apparent,
        relative_humidity_2m: scene.humidity,
        is_day: scene.isDay,
        weather_code: scene.code,
        wind_speed_10m: scene.wind,
      },
    });
    return;
  }

  json(response, 404, { error: true });
});

server.listen(ports.weatherProviderPort, "127.0.0.1", () => {
  console.log(`假天气服务已监听 127.0.0.1:${ports.weatherProviderPort}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
