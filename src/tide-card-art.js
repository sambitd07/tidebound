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

  function plate(index){
    const [top,horizon,base] = [
      ['#36786b','#ffe3a0','#0c2d28'],['#884047','#ffbb65','#5a2421'],
      ['#ba5726','#ffe397','#562c1b'],['#439798','#ffefa0','#223d31'],
      ['#38446c','#fabb98','#151b37']
    ][index];
    const defs = grad('sky',[[0,top],[.43,horizon],[1,base]])
      +grad('fade',[[0,base,0],[.62,base,0],[.79,base,.94],[1,base]])
      +(index===1?grad('pot',[[0,'#9e4024'],[.24,'#ffb25f'],[.54,'#d7602f'],[.88,'#8c3121'],[1,'#b04928']],true):'')
      +'<filter id="CARD-fibre"><feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="2" stitchTiles="stitch"/></filter>';
    const frond = line('M4 245Q3 195 30 171',gold,2)
      +times(8,i=>place(7+i*i*.31,231-i*8,.95-i*.05,
        path('M0 0Q4 -14 17 -14Q11 -3 0 0',i%2?gold:'#c08e3a'),i*3));
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" stroke-linejoin="round" stroke-linecap="round">'
      +'<defs>'+defs+'</defs>'
      +[timber,clay,grain,wool,ore][index]()
      +path('M0 0H200V300H0Z',paint('fade'))
      +'<path d="M0 0H200V300H0Z" filter="url(#CARD-fibre)" opacity=".03"/>'
      +frond+'<g transform="translate(200) scale(-1 1)">'+frond+'</g>'
      +line('M23 229Q58 234 90 229M110 229Q142 234 177 229',gold,1.4)
      +star(100,229,.78)+dot(88,229,2,gold)+dot(112,229,2,gold)+'</svg>';
  }
  return index => {
    if (!Number.isInteger(index) || index<0 || index>4) return '';
    const template = plates[index] ??= plate(index);
    return template.replaceAll('CARD-', 'tide-plate-'+(++serial)+'-');
  };
})();
