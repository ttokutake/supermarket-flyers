export function Market() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 960 260"
      width="960"
      height="260"
    >
      <title>お店の前に並ぶ猫と柴犬</title>
      <defs>
        <g id="cloud" fill="#fff" opacity=".86">
          <path d="M0 0Q3-15 23-14C27-44 68-46 74-15Q97-19 101 0Z" />
        </g>
        <g
          id="tree"
          stroke="#344c3b"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path
            d="M-8-34C-43-38-35-73-25-82C-31-123 24-135 24-86C45-63 29-24-8-34Z"
            fill="#98be64"
          />
          <path d="M0 0v-86m0 26-14-15M0-48l14-17" fill="none" />
          <path d="m-14-92 4-7m20 24 3-5" stroke="#e4ee9f" />
        </g>
        <g id="crate" stroke="#493d2e" strokeWidth="2.8" strokeLinejoin="round">
          <rect x="0" y="0" width="61" height="24" rx="3" fill="#f3b464" />
          <path d="M0 12h61M6 6h2m44 12h3M22 6h17" strokeLinecap="round" />
        </g>
        <g id="produce" stroke="#483d31" strokeWidth="2.5">
          <circle cx="13" cy="-5" r="10" />
          <circle cx="45" cy="-6" r="11" />
          <circle cx="28" cy="-12" r="11" />
          <circle cx="20" cy="0" r="10" />
          <circle cx="38" cy="0" r="10" />
          <path
            d="M28-21q-12-1-9-10 10-1 9 10 6-10 13-6-2 9-13 6"
            fill="#7aba52"
          />
          <use href="#crate" />
        </g>
        <pattern
          id="windows"
          width="24"
          height="22"
          patternUnits="userSpaceOnUse"
        >
          <path d="M5 2h9v12H5Z" fill="#fff" opacity=".6" />
        </pattern>
        <g id="town">
          <path
            id="city"
            d="M0 210V75h78v56h45V99h16V72h37V55h23v17h24v79h38v-42h63v102Z"
            fill="#bda577"
            opacity=".33"
          />
          <path
            d="M146 80h74v96h-74zM264 114h54v77h-54zM0 88h70v87H0z"
            fill="url(#windows)"
          />
          <path
            d="M0 211v-45q21-55 57-20 41-48 74 13 32-18 55 16 26-48 62-10 38-29 79 19v27"
            fill="#c1d48b"
          />
        </g>
      </defs>
      <use href="#cloud" x="201" y="69" />
      <use href="#cloud" transform="translate(646 84) scale(.72)" />
      <use href="#cloud" transform="translate(40 43) scale(.64)" />
      <use href="#cloud" x="822" y="56" />
      <circle cx="637" cy="54" r="24" fill="#ffc95c" />
      <use href="#town" />
      <use href="#town" transform="translate(960 0) scale(-1 1)" />
      <path d="M0 209Q480 183 960 209v51H0" fill="#f6dba8" />
      <g fill="none" stroke="#534532" strokeLinecap="round" strokeWidth="3">
        <path d="M314 48q10 0 13 9 3-9 13-9m-48 24q7 0 10 7 4-7 9-7M730 37q7 0 10 7 3-7 10-7" />
        <path
          d="M100 210h77m17 18h36m492-8h44m38-7h75m-625 32h20m393-3h33"
          opacity=".5"
        />
      </g>
      <ellipse
        cx="478"
        cy="225"
        rx="223"
        ry="17"
        fill="#daac6d"
        opacity=".52"
      />
      <use href="#tree" transform="translate(293 220) scale(.94)" />
      <use href="#tree" transform="translate(677 219) scale(-1.05 1.05)" />
      <g
        stroke="#473b30"
        strokeWidth="3.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <rect x="350" y="58" width="260" height="163" rx="4" fill="#fff9e4" />
        <path d="M350 100h260v49H350" fill="#ead0a5" stroke="none" />
        <rect x="362" y="129" width="236" height="73" fill="#96cbc7" />
        <path d="M363 144h234v12H363z" fill="#76aba7" stroke="none" />
        <path
          d="m388 157-14 18m23-11-9 11m185-19-14 18m27-15-10 13"
          stroke="#e6ffe9"
          strokeWidth="5"
        />
        <path d="M430 221v-89h100v89Z" fill="#f5c77b" />
        <path d="M440 220v-82h80v82Z" fill="#82b7b6" />
        <path d="M480 142v77m-8-42v17m16-17v17" fill="none" />
        <path d="M449 157h22v12h-22z" fill="#fff4d7" strokeWidth="2.5" />
        <rect x="421" y="217" width="118" height="8" rx="3" fill="#ddbb8b" />
        <rect x="342" y="53" width="276" height="12" rx="5" fill="#e7b06e" />
        <rect x="405" y="23" width="150" height="51" rx="10" fill="#fffdf0" />
        <g transform="translate(419 39)" fill="none" strokeWidth="4.5">
          <path d="M0 19V0l7 11L14 0v19M22 19l7-19 7 19m-11-6h9M44 19V0h7c9 0 9 10 0 10h-7m6 0 8 9M66 0v19m13-19L66 11m6-5 9 13M101 0H89v19h12m-12-10h10m9-9h14m-7 0v19" />
        </g>
        <path d="M342 84h276l21.5 38h-319Z" fill="#fff8df" />
        <path
          d="M342 84h25l-17.5 38h-29ZM392 84h25l-9.5 38h-29ZM442 84h25l-1.5 38h-29ZM492 84h25l6.5 38h-29ZM542 84h25l14.5 38h-29ZM592 84h26l21.5 38h-29Z"
          fill="var(--accent)"
          stroke="none"
        />
        <path d="M342 84h276l21.5 38h-319Z" fill="none" />
        <g fill="var(--accent)" strokeWidth="3">
          <path id="valance" d="M320.5 122h29v5c0 20-29 20-29 0Z" />
          <use href="#valance" x="29" fill="#fff8df" />
          <use href="#valance" x="58" />
          <use href="#valance" x="87" fill="#fff8df" />
          <use href="#valance" x="116" />
          <use href="#valance" x="145" fill="#fff8df" />
          <use href="#valance" x="174" />
          <use href="#valance" x="203" fill="#fff8df" />
          <use href="#valance" x="232" />
          <use href="#valance" x="261" fill="#fff8df" />
          <use href="#valance" x="290" />
        </g>
        <use href="#crate" x="333" y="200" />
        <use href="#produce" x="333" y="175" fill="#fa6444" />
        <use href="#produce" x="370" y="204" fill="#ffb62c" />
        <use href="#produce" x="538" y="202" fill="#99c85b" />
        <g transform="translate(599 171)">
          <path d="M15 0h32l11 55h-9l-6-28H20Z" fill="#b18356" />
          <path d="M0 56 10 0h40L40 56h-7l1-6H9l-1 6Z" fill="#efba7a" />
          <path d="M9 43 15 6h27l-6 37Z" fill="#385c51" strokeWidth="2" />
          <path
            d="M19 17h16m-17 7h12m-13 8h15"
            stroke="#fff3d7"
            strokeWidth="2.5"
          />
        </g>
        <g transform="translate(312 230)" strokeWidth="3">
          <path
            d="M-9-5q-34 4-28-24c3-8 12-5 10 2q-4 16 18 12Z"
            fill="#e89846"
          />
          <path
            d="M-14-1q-8-7 4-25l-4-21 13 8h8l11-7-1 16q-1 6-6 8Q24-2 10 0Z"
            fill="#ffbc5b"
          />
          <path d="M-5-2v-6m12 6v-6m-1-24v1m-12-1v1m5 3h2M-3-38v3m6-3v3" />
        </g>
        <g transform="translate(355 233)" strokeWidth="3" fill="#e8873f">
          <path d="M11-5C30-3 38-24 25-29C13-34 7-19 16-15C24-12 26-22 20-21" />
          <path d="M-10-23Q-15-14-13-3Q-11 0 12-2C21-2 18-19 8-24Z" />
          <path
            d="M-10-21Q-13-13-11-3.5H1Q4-14-4-21Z"
            fill="#fff3d1"
            stroke="none"
          />
          <path d="M-6-2v-7M2-2v-7M8-3Q6-7 10-9" fill="none" />
          <path d="M-16-34L-15-48Q-15-51-12-49L-6-43Q-2-44 3-42L12-50Q14-51 14-48L14-33Q16-20-3-20Q-18-20-20-29Q-21-32-16-34Z" />
          <path
            d="M-18.5-30Q-16-34-10-32Q-5-29 10-33Q8-22-4-21.5Q-16-21.5-18.5-30Z"
            fill="#fff3d1"
            stroke="none"
          />
          <path d="M-12-36v1m14-1v1" strokeWidth="3.6" />
          <path d="M-14-30h5l-2.5 2.5Z" fill="#473b30" strokeWidth="2" />
          <path d="M-12-27Q-9-24-6-27" fill="none" strokeWidth="2" />
        </g>
      </g>
    </svg>
  );
}
