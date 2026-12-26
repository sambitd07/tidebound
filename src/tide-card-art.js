// Tidebound miniature plates, in the same order as GOODS. Build the linework
// once per illustration. A private ID prefix keeps fragment references local
// even when a second hand or a dialog is mounted beside the first.
const tideCardArt = (() => {
  const plates = [], gold = '#ffda86', sun = '#fff2bb', ink = '#182c25';
  let serial = 0;
  const times = (n,f) => Array.from({length:n}, (_,i)=>f(i)).join('');
  const path = (d,c,a=1) => `<path fill="${c}" opacity="${a}" d="${d}"/>`;
  const line = (d,c,w=1,a=1) => `<path fill="none" stroke="${c}" stroke-width="${w}" opacity="${a}" d="${d}"/>`;
  const dot = (x,y,r,c,a=1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${a}"/>`;
  const place = (x,y,s,content,angle=0) =>
    `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})">${content}</g>`;
  const grad = (name,stops,across=false) =>
    `<linearGradient id="CARD-${name}" x2="${across?1:0}" y2="${across?0:1}">${stops.map(([offset,c,a=1])=>
      `<stop offset="${offset}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
  const paint = name => 'url(#CARD-'+name+')';
  const star = (x,y,s=1) => place(x,y,s,path('M0 -12Q1 -1 8 0Q1 1 0 12Q-1 1 -8 0Q-1 -1 0 -12',sun));

  function sky(x,y) {
    const cloud = path('M0 0Q6 -4 16 -4Q24 -12 36 -9C51 -32 70 -26 75 -13Q87 -15 94 -6L130 -2L61 -1L88 2Z',sun,.68)
      +line('M25 5H75M51 8H95M95 4H118',sun,1.5,.65);
    const bird = path('M-11 -4Q-2 -4 0 0Q5 -5 13 -4Q4 -2 0 4Q-3 0 -11 -4',ink,.87);
    return path('M0 0H200V300H0Z',paint('sky'))
      +place(x,y,1,times(36,i=>place(0,0,1,path('M-1 -33L-3 -132L3 -132L1 -33Z',gold,.17),i*10))
      +dot(0,0,42,sun,.15)+dot(0,0,28,sun)
      +line('M-33 0a33 33 0 1 0 66 0a33 33 0 1 0 -66 0',sun,1.4,.86))
      +place(-49,81,.88,cloud)+place(126,104,.94,cloud)
      +place(42,99,.45,cloud)+place(76,49,.78,bird,-9)+place(51,62,.54,bird,-18)
      +place(95,57,.39,bird,5);
  }

  function fir(x,y,s,c,lit) {
    return place(x,y,s,path('M-2 4L0 -118L3 5Z',c)
      +times(10,i=>{
        const w=5+i*2.15, h=-116+i*9;
        return place(0,h,w/23,path('M0 -7Q-8 11 -24 18L-14 17L-19 23L-7 19L-10 25L0 21L16 25L13 20L23 22Q10 12 0 -7',c)
          +(lit?path('M0 -6Q-8 11 -24 18L-13 16L-16 19L-4 13L-7 19L0 14L3 16Z',lit):''));
      }));
  }
  function timber() {
    function log(x,y,s) {
      return place(x,y,s,
        path('M-11 -18L59 -45Q82 -49 85 -20L9 20Z','#5d3827')
        +path('M-8 -17L59 -45Q73 -46 78 -38L10 -12Z','#b66b39')
        +line('M2 -17L65 -41M22 -6L62 -22M42 -9L75 -25M18 6L36 -3M20 -14L53 -29','#f2b95c',2,.72)
        +dot(0,0,22,'#402f24')+dot(0,0,18,'#efa95b')
        +path('M-16 5A17 17 0 0 1 15 -8Q-5 -14 -16 5',sun)
        +line('M-12 3A12 13 0 1 0 -10 -7Q-2 -12 -1 -6M-4 -4Q8 -9 8 1T-6 6Q-12 -2 -2 -1T0 4M13 13L8 5M-17 4L-11 5','#99522d',1.7));
    }
    return sky(130,85)
      +path('M0 93L40 113L77 92L113 125L162 96L200 108V300H0Z','#86a379')
      +times(14,i=>fir(i*16,161,.27+(i*7%11)*.024,'#41735d'))
      +path('M0 133Q67 155 200 123V300H0Z','#23564b')
      +path('M108 144C162 150 53 154 155 161L177 180L68 188Q14 171 113 166C143 159 38 149 108 144','#9fc99d')
      +line('M65 173H111M88 170H120M94 148H120M126 164H147',sun,2)
      +fir(15,197,1.12,'#12463e','#387952')+fir(172,186,.84,'#174935','#679044')
      +fir(62,189,1.29,'#0d3f34','#6a9d50')+fir(113,171,.58,'#1e5140','#709f53')+fir(207,204,1.54,'#113a32','#3d804a')
      +path('M0 159L70 180L107 192L200 161V300H0Z','#193c2c')
      +log(105,207,.88)+log(60,209,1.06)+log(83,175,.96);
  }

  function clay() {
    const mesa=(x,y,s)=>place(x,y,s,
      path('M-9 88L6 65L15 59L22 25L27 23L30 0L73 1L77 30L88 42L97 71L112 88Z','#ac4330')
      +path('M-9 88L6 65L15 59L22 25L27 23L30 0L61 2L46 17L50 30L35 56L40 59L23 66L24 76Z','#f19150')
      +path('M49 3L74 0L76 30L70 27L66 7L58 58L53 21L50 38Z','#7f3730')
      +line('M26 24L46 19M19 44L36 41M16 53L32 50M1 76L32 69M28 4L60 0',gold,3,.71));
    return sky(111,79)
      +path('M0 141L53 94L97 123L143 108L200 136V300H0Z','#d58663')
      +mesa(99,90,1.15)+mesa(-40,72,1.29)
      +path('M0 146L109 175L200 128V300H0Z','#803733')
      +path('M0 185Q41 158 173 207L200 174V300H0Z','#ce663d')
      +line('M-4 174Q50 154 119 184M148 169L200 140M157 178L200 156','#f6ab62',3)
      +line('M75 123C20 91 27 154 59 165M125 123C180 91 173 154 141 165','#622b25',15)
      +line('M75 120C20 88 27 151 59 162M125 120C180 88 173 151 141 162','#efa14d',7)
      +path('M71 101Q82 116 64 132C39 157 56 180 78 209L74 216H126L122 209C144 180 161 157 136 132Q118 116 129 101Z',paint('pot'))
      +path('M67 101Q100 95 133 101L130 110Q99 113 70 110Z','#813628')
      +line('M67 101Q100 95 133 101M76 213H124M68 129Q100 136 132 129M56 152Q100 164 144 152M59 175Q100 189 141 175',gold,4)
      +path('M55 157Q100 170 145 157L141 173Q100 185 59 173Z','#6f3029')
      +line('M59 162L69 173L79 167L89 177L100 168L111 177L121 167L132 173L141 162',gold,3)
      +line('M60 146L72 133M65 181L76 197',sun,4,.64);
  }
  function grain() {
    function wheat(x,y,s,a) {
      const kernel = path('M0 0Q-14 -2 -11 -16Q1 -11 0 0','#ffcf45')
        +line('M-2 -3L-10 -14L-14 -24',sun,1.7);
      return place(x,y,s,
        line('M0 2V-97','#d67b22',6)+line('M0 2V-91',gold,2)
        +path('M-1 -11Q-30 -45 -25 -60Q-4 -44 -1 -11M0 -26Q12 -65 25 -67Q18 -46 0 -26','#d69127')
        +path('M0 -82Q-10 -90 0 -111Q12 -91 0 -82',gold)
        +times(5,i=>place(0,-43-i*10,1,kernel+'<g transform="scale(-1 1)">'+kernel+'</g>')),a);
    }
    return sky(131,84)
      +path('M0 128Q41 82 114 132Q171 111 200 111V300H0Z','#cd9240')
      +path('M0 114Q91 120 200 153V300H0Z','#ffc14d')
      +path('M0 141Q119 172 200 119V300H0Z','#b86c23')
      +path('M-5 164Q115 184 201 124V300H-5Z','#f1a831')
      +times(9,i=>line('M'+(i*34-70)+' 230Q138 145 200 133','#9b5521',2.6,.77))
      +path('M34 146L45 83H81L91 148Q64 142 34 146','#fbda91')
      +path('M70 85L81 84L91 148L68 145Z','#bf6f2e')
      +path('M31 84L64 57L93 84ZM52 144V129Q61 119 68 129V144M75 104H82V115H75Z','#713923')
      +place(62,90,1,times(4,i=>place(0,0,1,
        path('M-4 -8L-7 -53H6L2 -9Z','#723723')
        +path('M-4 -18L-5 -50H4L1 -18Z',sun)+line('M0 0V-55','#713321',3),i*90+32))+dot(0,0,6,'#884327')+dot(0,0,3,gold))
      +path('M0 188Q61 216 200 164V300H0Z','#7f451c')
      +wheat(87,238,1.02,-28)+wheat(110,241,1.02,30)+wheat(100,224,1.13,5);
  }

  function wool() {
    function sheep(x,y,s) {
      return place(x,y,s,
        path('M-34 0H-21L-25 44H-33ZM13 0H25L28 43H18ZM-10 0H-3V37H-12ZM33 0H43L41 34H35Z','#373329')
        +path('M-44 12Q-65 4 -53 -19Q-59 -34 -38 -42Q-32 -58 -12 -51Q4 -62 18 -50Q41 -52 41 -37Q61 -32 52 -14Q62 6 43 11Q35 32 12 23Q-4 36 -21 24Q-39 26 -44 12Z','#dbd4ae')
        +path('M-48 -7Q-63 -25 -42 -37Q-40 -52 -18 -48Q-3 -62 14 -48Q41 -50 40 -30Q45 5 20 8Q3 26 -12 12Q-29 22 -33 7Q-47 8 -48 -7Z','#fff5d5')
        +line('M-36 -18Q-32 -32 -20 -27Q-13 -25 -19 -18Q-24 -15 -25 -21M-19 -1Q-6 7 -4 -6M-41 -4Q-38 2 -30 0','#d4b895',3)
        +path('M21 -38Q11 -55 -6 -43Q1 -30 14 -29Q7 -1 34 1Q57 -9 49 -32Q67 -33 72 -46Q63 -53 48 -44Q35 -55 21 -38Z','#2e302c')
        +path('M35 -35L44 -31L45 -17L40 -8L36 -12Z','#62513e')
        +dot(25,-23,2.4,sun)+dot(43,-24,2.2,sun)
        +path('M15 -35Q6 -46 19 -52Q23 -62 35 -57Q54 -59 54 -44Q58 -39 51 -36Q43 -32 37 -38Q29 -30 23 -37Q18 -32 15 -35','#fff2d6'));
    }
    return sky(119,78)
      +path('M0 116L53 93L108 117L162 87L200 95V300H0Z','#81a686')
      +path('M0 96Q96 110 200 152V300H0Z','#aac665')
      +path('M0 135Q129 98 200 117V300H0Z','#7ca153')
      +path('M0 129Q42 122 200 171V300H0Z','#c6cb68')
      +path('M0 156Q103 170 200 136V300H0Z','#606c38')
      +times(7,i=>fir(142+i*11,123-i*2,.24+i%3*.081,'#315648'))
      +sheep(41,124,.32)+sheep(92,181,1.1)
      +path('M0 183L45 211L60 197L85 220L114 211L137 219L200 173V300H0Z','#335438')
      +times(16,i=>place(i*14,197+i*11%27,.78+i%3*.19,
        line('M0 45Q4 13 0 0','#8b9d43',3)
        +times(5,j=>place(0,0,1,dot(0,4,3,sun),j*72))+dot(0,0,2.5,'#e08c28')));
  }

  function ore() {
    function crystal(x,y,s,a){
      return place(x,y,s,path('M-21 -11V-66L0 -96L21 -66V-10L0 0Z','#324465')
        +path('M-21 -11V-66L-6 -59L-4 -2Z','#aac8d4')
        +path('M-21 -66L0 -96L-6 -59Z','#fff8d2')
        +path('M-6 -59L0 -96L21 -66Z','#a8afcb')
        +path('M-6 -59L13 -64L14 -12L-4 -2Z','#71829f')
        +line('M-21 -66L-6 -59L21 -66M-6 -59L-4 -2M-16 -30V-47M-11 -43V-52',sun,1.55)
        +line('M-3 -34L11 -47M-3 -27L8 -37M1 -26L10 -33','#b9caca',1.5));
    }
    return sky(135,69)
      +path('M0 83L75 122L177 66L200 79V300H0Z','#8a95b1')
      +path('M0 146L30 103L53 96L88 44L113 86L133 94L151 123L170 103L200 137V300H0Z','#59627e')
      +path('M0 146L30 103L53 96L88 44L75 97L87 90L76 113L58 119L25 160Z','#bdd0d7')
      +path('M88 44L113 86L133 94L144 115L105 92L111 108L91 84L84 105L78 81L62 101L66 88L46 105Z','#fff3cf')
      +path('M88 44L113 86L133 94L111 89L103 81L110 95L98 85Z','#cad1db')
      +path('M0 119L54 155L127 135L200 113V300H0Z','#374664')
      +times(14,i=>fir(i*17,185,.3+(i*3%7)*.058,'#1b2f48'))
      +path('M0 136L54 174L114 161L157 166L200 149V300H0Z','#232a44')
      +crystal(84,220,.88,-42)+crystal(118,210,1,28)+crystal(102,217,1.15,-7)
      +crystal(75,222,.62,-16)+crystal(126,222,.65,51)+star(90,109,1.38)+star(155,143,.8);
  }

  // Development cards share the engraved border and a lower title reserve.
  const names=['Knight','Point','Road Building','Invention','Monopoly'];
  const brass=paint('brass');
  const ring=(x,y,rx,ry,color,width=1,fill='none',angle=0)=>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${angle} ${x} ${y})" stroke="${color}" stroke-width="${width}" fill="${fill}"/>`;
  function pennant(x,y,s,c) {
    return place(x,y,s,line('M0 0V-64','#482f2a',3)
      +path('M0 -61C12 -70 24 -51 48 -63Q37 -54 30 -52L43 -47Q34 -42 20 -46L20 -40L0 -45Z',c)
      +path('M1 -60Q7 -64 21 -56L20 -46L1 -49Z',sun,.28)
      +dot(0,-65,3,gold));
  }
  function knight() {
    const wall='#512b3c';
    const tower=(x,y,s)=>place(x,y,s,
      path('M-19 0V-52L-24 -60V-75H-14V-67H-5V-75H5V-67H14V-75H24V-60L19 -52V0Z',wall)
      +path('M-19 0V-52L-24 -60H-4V0Z','#9d4a42')
      +line('M-23 -60H22M-18 -53H17M-10 -40V-30',gold,2));
    return sky(138,83)
      +path('M0 101L43 118L93 96L138 135L200 98V300H0Z','#ba6152')
      +path('M0 138L200 122V300H0Z','#70333d')
      +tower(173,181,.79)+tower(26,188,1.09)+pennant(23,111,.73,'#ab3539')
      +path('M0 148L200 164V300H0Z',wall)
      // Crimson plume swept back over the steel helm.
      +path('M106 98C124 52 76 41 48 53Q27 64 20 86Q35 76 42 79L31 97Q58 95 66 80L62 90Q87 85 85 103Z','#8b2036')
      +path('M104 86Q109 64 85 57Q56 48 35 72Q48 63 76 64Q57 68 45 82Q66 78 74 71Q93 68 95 92Z','#ed4c37')
      +line('M44 61Q78 40 101 65M44 85L58 79M69 74L77 70','#ffad63',3)
      +path('M82 97L78 83L101 78L108 90Z',brass)
      +path('M27 224Q42 198 65 193L71 167L133 166L138 194Q169 198 181 224Z','#172b43')
      +path('M34 213Q58 194 87 188L139 184L153 200L105 216Z','#789197')
      +path('M64 186Q51 163 52 131Q58 88 102 87Q144 88 147 134L138 184L108 205Z',paint('steel'))
      +path('M57 130Q62 85 109 91Q85 102 80 138Z','#e9ead4')
      +path('M101 87Q136 87 145 130L124 128Q121 101 101 87Z','#526483')
      +line('M54 133Q56 91 100 87Q139 88 146 129',gold,3.2)
      +path('M48 123L111 119L152 113L151 130L109 144L52 141Z','#172337')
      +path('M51 137L109 139L151 126L143 183L107 204L60 185Z',paint('steel'))
      +path('M109 139L151 126L143 183L107 204Z','#374466')
      +line('M49 121L111 117L151 112M51 137L109 139L151 126M61 184L107 204L142 183',gold,3.2)
      +path('M101 90L115 119L109 162L101 142L107 119Z',brass)
      +times(5,i=>line('M'+(66+i*8)+' '+(151+i*.7)+'l2 '+(18+i*2),'#233248',4.4))
      +times(3,i=>line('M'+(120+i*8)+' '+(152-i*3)+'l-2 23','#142139',3.6))
      +dot(55,131,7,'#805027')+dot(55,131,4.5,gold)
      +star(74,100,1.1)+star(143,128,.65);
  }

  function point() {
    const jewel=path('M0 -57L13 -16L53 -17L21 8L32 47L0 23L-32 47L-21 8L-53 -17L-13 -16Z','#a96224')
      +times(5,i=>place(0,0,1,
        path('M0 -57L13 -16L0 0L-13 -16Z',gold)
        +path('M0 -57L13 -16L0 0Z','#dc822c')
        +path('M0 -57L-13 -16L0 -35Z',sun),i*72))
      +dot(0,0,11,'#874022')+dot(0,0,8.5,'#d24c3e')+star(-2,-3,.55);
    return sky(100,96)
      +path('M0 128L25 108L78 144L172 115L200 125V300H0Z','#794874')
      +path('M0 154L46 133L108 162L170 126L200 149V300H0Z','#472e59')
      +times(7,i=>place(i*34,190,1,path('M-8 0V-27L0 -52L9 -27V0Z','#322249')+line('M-4 -24V-15',gold,2)))
      +path('M0 178L200 168V300H0Z','#2e2543')
      +path('M68 63L90 55L103 93L117 55L141 65L119 113H82Z','#303881')
      +line('M72 63L94 106M136 65L114 106',gold,3)
      +path('M75 146L47 219L72 208L85 228L107 158L122 225L137 207L160 211L128 145Z','#90244b')
      +path('M78 159L59 208L75 199L83 211L97 168L116 172L126 212L136 199L150 202L128 157Z','#ef5748')
      +ring(100,94,12,12,gold,5)
      +dot(100,141,60,'#8d4a24')+dot(100,137,59,brass)
      +ring(100,137,52,52,'#844825',3,'#482857')
      +times(40,i=>place(100,137,1,dot(0,-55.5,1.4,sun),9*i))
      +place(100,137,.84,jewel)
      +star(63,96,1.6)+star(160,144,.95)+star(45,156,.75);
  }

  function road() {
    const stone='#d5965a';
    const arch=place(0,0,1,
      path('M-26 49V0H26V49H16V29A16 16 0 0 0 -16 29V49Z','#764936')
      +path('M-26 0H26V7H-26ZM-24 49V29A24 24 0 0 1 24 29V49H18V29A18 18 0 0 0 -18 29V49Z',stone)
      +times(7,i=>place(0,29,1,line('M0 -18V-24','#87573a',1.5),i*25-75))
      +line('M-24 32H-18M-24 41H-18M18 32H24M18 41H24M-25 2H24',sun,1.1));
    return sky(129,69)
      +path('M0 110L60 69L98 104L165 84L200 98V300H0Z','#89a187')
      +path('M0 78L61 126L140 98L178 77L200 66V300H0Z','#476953')
      +times(9,i=>fir(i*24,137,.18+i%3*.083,'#265940'))
      +path('M0 156L200 115V300H0Z','#477a70')
      +line('M-5 158H88M55 166H125M89 156H139M28 173H123M81 162H101M6 183H60','#b4e4bc',2.4)
      +place(24,111,.94,arch)+place(72,111,.94,arch)+place(120,111,.94,arch)+place(168,111,.94,arch)
      +path('M0 106H200V112H0Z',stone)
      +times(15,i=>path('M'+(i*14)+' 108v-5h7v5Z','#edb676'))
      +pennant(164,104,.59,'#b03729')
      +path('M0 182L83 176Q182 168 151 153L140 139L200 104V300H0Z','#678046')
      +path('M0 149L72 177L200 201V300H0Z','#264b36')
      +path('M180 109C133 155 254 165 109 183Q79 195 165 235H28C-15 178 86 177 121 172C219 157 131 154 180 109Z','#6f4231')
      +path('M180 109C141 155 246 162 105 179Q57 193 164 235H44C-10 184 85 178 121 172C218 157 131 154 180 109Z','#f1b664')
      +line('M148 225L63 228M120 216L43 219M97 206L36 208M86 198L39 199M85 191L49 191M91 184L69 184M109 179L98 175M137 176L129 171M158 172L147 167M175 166L160 163M183 161L168 159M181 153L168 155M179 147L167 150','#b57040',2)
      +line('M81 229L69 218M94 217L84 207M61 206L60 199M78 198L73 191M112 179L132 178',sun,2)
      +fir(10,175,.75,'#163a30','#588840')+fir(191,184,.48,'#1b452e','#809d46')
      +path('M39 195L45 122H55L51 195Z','#4a2c22')
      +path('M42 192L47 122H51L47 192Z','#af6339')
      +path('M24 126L81 122L99 133L83 145L23 148Z','#733424')
      +path('M22 123L81 119L98 130L82 140L22 143Z','#ba6434')
      +line('M23 124L80 120L96 130M38 133L76 130L69 126M76 130L70 135',sun,2.6)
      +dot(29,133,2,ink)+star(90,131,.62);
  }

  function invention() {
    const bronze='#89482d';
    return sky(146,73)
      +path('M0 101L74 156L143 113L200 94V300H0Z','#215168')
      +path('M0 140L113 178L200 118V300H0Z','#143748')
      +times(25,i=>star((i*79)%200,23+(i*31)%124,.18+(i*23%5)*.072))
      +path('M0 196Q100 174 200 196V300H0Z','#0b283c')
      +ring(100,207,58,11,'#775341',4,brass)
      +ring(100,202,50,8,sun,2,'#87452d')
      +path('M64 205Q92 195 88 168H112Q108 195 136 205Z',brass)
      +line('M86 183H114M81 194H119',bronze,3)
      +place(100,123,1,
        line('M0 -70V73',bronze,7)+line('M0 -70V73',sun,2.6)
        +dot(0,-69,6,gold)+dot(0,69,6,gold)
        +ring(0,0,56,56,bronze,9,'#143c45')
        +ring(0,0,56,56,brass,6)
        +ring(0,0,29,54,'#5d948c',2.4)
        +ring(0,0,44,46,'#5d948c',1.8,'none',25)
        +ring(0,0,54,19,'#62a69f',1.5)
        +times(18,i=>place(0,0,1,dot(0,50,1.5,gold),i*20))
        +dot(0,0,24,'#d48731',.5)+dot(0,0,19,'#fba52d')+dot(-4,-4,13,sun)
        +times(12,i=>place(0,0,1,path('M-2 -21L0 -31L2 -21Z',gold),i*30))
        +ring(0,0,71,18,bronze,8,'none',-18)
        +ring(0,0,71,18,brass,5,'none',-18)
        +ring(0,0,18,56,gold,3,'none',-32)
        +dot(-52,30,9,bronze)+dot(-53,29,7,'#e36138')+dot(-55,27,3,sun)
        +dot(41,-29,7,'#4bb9ad')+dot(39,-31,3,sun),23)
      +star(141,84,1.1)+star(38,127,.77)+star(69,180,.9);
  }

  function monopoly() {
    const coin=(x,y,s,n)=>place(x,y,s,
      times(n,i=>place(0,-i*5,1,ring(0,0,19,6,'#6a3d22',2,brass)
        +line('M-17 1V-1M-13 3V0M-9 4V2M-5 5V2M0 5V3M5 5V2','#8a4622',1.3)))
      +ring(0,-n*5+3,19,6,sun,1.6,'#f3a83d')
      +ring(0,-n*5+3,13,3.8,'#9e5420',1.5));
    function mast(x,y,s,fill){
      const sail=(dy)=>place(0,dy,1,
        path('M-24 0Q-40 20 -20 36Q10 30 27 38Q12 17 24 0Z',fill)
        +path('M-24 0Q-40 20 -20 36L-9 34Q-21 16 -12 0Z',sun,.49)
        +path('M12 0Q9 22 27 38Q12 17 24 0Z','#7f2931',.53)
        +line('M-27 0H27','#452529',2.5)
        +line('M-19 33Q3 28 23 35',gold,1.5));
      return place(x,y,s,
        pennant(0,35,.63,'#a42d3a')+line('M0 0V97','#352634',4)
        +line('M-34 93L0 5L37 93M-42 87L-23 7M45 94L22 6','#673737',1.5)
        +place(0,5,.88,sail(0))+place(0,43,1.12,sail(0))
        +place(-4,61,.8,path('M0 -16L3 -3L15 0L3 3L0 16L-3 3L-15 0L-3 -3Z',gold)));
    }
    return sky(63,84)
      +path('M0 138L17 119L58 143L148 133L200 101V182H0Z','#995646')
      +path('M0 144H200V300H0Z','#187068')
      +line('M0 148H88M144 153H216M13 153H57M6 169H48M138 167H200M17 177H69M100 183H169M48 191H159','#85ceae',2)
      +mast(51,95,.59,'#ffc773')+mast(96,56,.98,'#c23836')+mast(146,85,.7,'#ea7240')
      +path('M23 130L59 140L66 149L144 145L182 131L159 168L51 171Q28 155 23 130Z','#472532')
      +line('M24 131L57 141L65 149L145 145L184 129M37 151Q92 166 174 149M51 169L158 166',gold,2.6)
      +times(8,i=>dot(56+13*i,151+Math.sin(i*.42)*4,2,sun))
      +path('M0 177L38 173L75 193L153 185L200 174V300H0Z','#113f42')
      +coin(81,205,1,7)+coin(119,203,.96,4)+coin(141,211,.73,3)
      +place(99,197,1,
        dot(0,0,22,'#8a4825')+dot(-2,-2,21,brass)
        +ring(-2,-2,16,16,'#a85a2b',2)
        +path('M-2 -16L3 -6L11 -4L4 1L6 11L-2 6L-11 11L-9 1L-16 -4L-7 -6Z','#a35b24'))
      +star(65,172,1)+star(111,182,.9);
  }

  function plate(index){
    const [top,horizon,base] = [
      ['#36786b','#ffe3a0','#0c2d28'],['#884047','#ffbb65','#5a2421'],
      ['#ba5726','#ffe397','#562c1b'],['#439798','#ffefa0','#223d31'],
      ['#38446c','#fabb98','#151b37'],['#68233a','#ffaa58','#2b1d33'],
      ['#70305a','#ffbb7e','#281c3f'],['#37767d','#ffdf88','#1c3529'],
      ['#11213f','#3d9d9a','#102134'],['#774136','#ffce66','#142e33']
    ][index];
    const defs = grad('sky',[[0,top],[.43,horizon],[1,base]])
      +(index>=5?grad('brass',[[0,'#9c5524'],[.23,'#ffc444'],[.43,'#fff1a2'],[.7,'#f2a437'],[1,'#934221']],true):'')
      +(index===5?grad('steel',[[0,'#5e7693'],[.24,'#c5dde0'],[.53,'#7b8fa8'],[.9,'#394363'],[1,'#8499ab']],true):'')
      +grad('fade',[[0,base,0],[.62,base,0],[.79,base,.94],[1,base]])
      +(index===1?grad('pot',[[0,'#9e4024'],[.24,'#ffb25f'],[.54,'#d7602f'],[.88,'#8c3121'],[1,'#b04928']],true):'')
      +'<filter id="CARD-fibre"><feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="2" stitchTiles="stitch"/></filter>';
    const frond = line('M4 245Q3 195 30 171',gold,2)
      +times(8,i=>place(7+i*i*.31,231-i*8,.95-i*.05,
        path('M0 0Q4 -14 17 -14Q11 -3 0 0',i%2?gold:'#c08e3a'),i*3));
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" stroke-linejoin="round" stroke-linecap="round">'
      +'<defs>'+defs+'</defs>'
      +[timber,clay,grain,wool,ore,knight,point,road,invention,monopoly][index]()
      +path('M0 0H200V300H0Z',paint('fade'))
      +'<path d="M0 0H200V300H0Z" filter="url(#CARD-fibre)" opacity=".03"/>'
      +frond+'<g transform="translate(200) scale(-1 1)">'+frond+'</g>'
      +line('M23 229Q58 234 90 229M110 229Q142 234 177 229',gold,1.4)
      +star(100,229,.78)+dot(88,229,2,gold)+dot(112,229,2,gold)+'</svg>';
  }
  return index => {
    if (typeof index==='string' && names.includes(index)) index=5+names.indexOf(index);
    else if (!Number.isInteger(index) || index<0 || index>4) return '';
    const template = plates[index] ??= plate(index);
    return template.replaceAll('CARD-', 'tide-plate-'+(++serial)+'-');
  };
})();
