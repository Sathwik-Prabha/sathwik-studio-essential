import { memo } from "react";

// A stepped cirque over a glacial lake. The gap between spurs frames the prompt.
export const Horizon = memo(function Horizon() {
  return (
    <svg
      className="horizon"
      aria-hidden="true"
      viewBox="0 0 720 460"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="iceSlope" x2="0" y2="1">
          <stop stopColor="var(--ridge)" />
          <stop offset="1" stopColor="var(--mist)" />
        </linearGradient>
        <linearGradient id="lagoon" x2="0" y2="1">
          <stop stopColor="var(--mist)" />
          <stop offset="1" stopColor="var(--shore)" />
        </linearGradient>
      </defs>
      <g fill="white" opacity="var(--haze)">
        <ellipse cx="80" cy="146" rx="54" ry="2" />
        <ellipse cx="124" cy="135" rx="24" ry="1.5" />
        <ellipse cx="651" cy="100" rx="64" ry="2" />
        <ellipse cx="598" cy="108" rx="35" ry="1" />
        {[
          [168, 86],
          [525, 61],
          [611, 153],
          [269, 43],
          [83, 111],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 2 ? 2 : 3} />
        ))}
      </g>
      <path
        fill="url(#iceSlope)"
        opacity=".5"
        d="M0 221 95 184 126 211 161 204 217 247 339 303 490 231 532 224 581 181 632 217 720 202V460H0Z"
      />
      <path
        fill="url(#iceSlope)"
        d="M0 199 36 219 78 172 125 238 142 231 191 277 286 342 407 363 533 299 607 226 635 235 679 158 720 206V460H0Z"
      />
      <path
        fill="var(--snow)"
        d="M36 219 78 172 125 238 90 211 85 219 73 195 65 211 57 207ZM635 235 679 158 720 206 693 192 690 201 677 183 672 208 665 203Z"
      />
      <path
        fill="var(--shore)"
        opacity=".75"
        d="M0 244 Q84 266 143 324T350 385Q546 393 650 293L720 246V460H0Z"
      />
      <path fill="url(#lagoon)" d="M0 370Q330 352 720 370V460H0Z" />
      <path
        fill="var(--mist)"
        d="M0 355Q100 369 184 394L54 401 229 417 0 442ZM720 344 519 387 670 391 565 399 720 426Z"
      />
      <path
        stroke="var(--snow)"
        opacity=".6"
        strokeWidth="2"
        d="M46 386h70m-45 25h65m462-34h44m-75 31h47"
      />
    </svg>
  );
});
