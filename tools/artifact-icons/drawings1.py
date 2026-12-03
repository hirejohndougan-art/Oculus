# Oculus artifact icons: flat two-tone, viewBox 0 0 64 64
D="#1d3461"; M="#3b5a8f"; C="#f3ead8"; O="#f28c28"; S="#7cc4ef"
def r(x,y,w,h,f=D,rx=0,extra=""): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{f}" {extra}/>'
def c(x,y,rad,f=D,extra=""): return f'<circle cx="{x}" cy="{y}" r="{rad}" fill="{f}" {extra}/>'
def p(d,f=D,extra=""): return f'<path d="{d}" fill="{f}" {extra}/>'
def ln(x1,y1,x2,y2,col=D,w=2.5,extra=""): return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{col}" stroke-width="{w}" stroke-linecap="round" {extra}/>'
def pl(pts,f=D,extra=""): return f'<polygon points="{pts}" fill="{f}" {extra}/>'
def lines(x,y,w,n,gap=5,col=M,ww=2):
    return "".join(ln(x,y+i*gap,x+(w if i%3!=2 else w*.6),y+i*gap,col,ww) for i in range(n))
def page(x=14,y=8,w=36,h=48,f=C): return r(x,y,w,h,D,3)+r(x+3,y+3,w-6,h-6,f,1)
def book(col=D,acc=O,spine=True):
    s=r(12,8,40,48,col,4)+r(16,8,4,48,M if col==D else D)+r(48,12,4,40,C)
    return s
I={}
# ---------- Documents
I["Letter"]=page()+lines(20,18,24,6)+p("M34 46 c4 -6 8 -6 10 0",f="none",extra=f'stroke="{O}" stroke-width="2.5"')
I["Envelope"]=r(8,16,48,32,D,3)+r(11,19,42,26,C,1)+p("M11 19 L32 36 L53 19",f="none",extra=f'stroke="{D}" stroke-width="2.5"')+r(42,22,8,9,O)
I["Postcard"]=r(6,14,52,36,D,3)+r(9,17,46,30,C)+ln(32,20,32,44,M,2)+lines(36,26,15,4,5)+r(45,20,7,8,O)+lines(13,24,15,3,5)
I["Telegram"]=page()+r(17,11,30,7,O)+lines(20,24,24,6)
I["Deed"]=page()+r(18,12,28,4,D)+lines(20,22,24,4)+c(38,46,6,O)+pl("35,50 33,58 37,55 38,58",O)
I["Certificate"]=r(6,12,52,40,D,3)+r(9,15,46,34,C)+r(16,20,32,3,D)+lines(18,28,28,3)+c(44,42,6,O)+r(16,42,16,2,M)
I["Diploma"]=r(10,22,44,20,C,10,f'stroke="{D}" stroke-width="3"')+c(10,32,10,D)+c(54,32,10,D)+r(28,38,8,14,O)+pl("28,52 32,48 36,52",C)
I["Ledger"]=book()+r(24,16,20,26,C,1)+lines(27,21,14,4,5,M)+ln(36,18,36,40,O,1.5)
I["Diary"]=book()+r(24,20,20,8,C,1)+r(44,8,4,22,O)+pl("44,30 46,27 48,30",O)
I["Scrapbook"]=r(10,8,44,48,M,4)+r(14,8,4,48,D)+r(22,14,14,12,C,1,'transform="rotate(-8 29 20)"')+r(30,30,16,14,C,1,'transform="rotate(6 38 37)"')+c(26,44,5,O)
I["Newspaper"]=r(8,10,48,44,D,2)+r(11,13,42,38,C)+r(14,16,36,6,D)+r(14,26,16,12,M)+lines(34,27,16,4,5)+lines(14,43,36,2,4)
I["Pamphlet"]=pl("10,14 32,10 32,54 10,50",D)+pl("32,10 54,14 54,50 32,54",M)+pl("14,18 30,15 30,48 14,46",C)+r(18,22,8,8,O)
I["Ticket"]=p("M6 20 h52 v8 a4 4 0 0 0 0 8 v8 h-52 v-8 a4 4 0 0 0 0 -8 z",D)+r(12,24,32,16,C,1)+ln(48,22,48,42,C,1.5,'stroke-dasharray="2 3"')+r(16,28,18,3,O)+r(16,34,12,2,M)
I["Receipt"]=p("M16 6 h32 v52 l-4 -3 l-4 3 l-4 -3 l-4 3 l-4 -3 l-4 3 l-4 -3 l-4 3 z",C,f'stroke="{D}" stroke-width="2.5" stroke-linejoin="round"')+lines(21,14,22,5,5)+r(21,42,22,3,O)
I["Bank check"]=r(4,18,56,28,D,3)+r(7,21,50,22,C)+lines(11,28,26,2,6)+r(40,26,13,6,O,1)+p("M11 39 c4 -4 6 4 10 0 s6 -4 10 0",f="none",extra=f'stroke="{D}" stroke-width="1.8"')
I["Menu"]=r(14,6,36,52,D,3)+r(17,9,30,46,C)+c(32,17,4,O)+lines(21,26,22,6,4.5)
I["Recipe card"]=r(6,14,52,36,D,3)+r(9,17,46,30,C)+r(9,17,46,6,O)+lines(13,29,38,4,4.5)
I["Sheet music"]=page()+"".join(ln(18,16+k*3,46,16+k*3,M,1) for k in range(5))+"".join(ln(18,34+k*3,46,34+k*3,M,1) for k in range(5))+c(24,22,2.3,D)+c(32,19,2.3,D)+c(40,40,2.3,O)+ln(26.3,22,26.3,13,D,1.5)+ln(34.3,19,34.3,10,D,1.5)
I["Map"]=pl("6,14 22,10 42,16 58,12 58,50 42,54 22,48 6,52",D)+pl("9,16 21,13 21,45 9,49",C)+pl("23,13 40,18 40,51 23,46",S)+pl("43,18 55,15 55,47 43,51",C)+c(31,30,4,O)+pl("28,31 31,38 34,31",O)
I["Blueprint"]=r(8,12,48,40,"#2f6db3",2)+"".join(ln(8,12+k*8,56,12+k*8,S,.6) for k in range(1,5))+r(16,20,18,14,"none",0,f'stroke="#fff" stroke-width="2"')+pl("16,20 25,13 34,20",'none',f'stroke="#fff" stroke-width="2"')+r(38,36,12,10,O)
# ---------- Photos & recordings
I["Photograph"]=r(8,12,48,40,C,2,f'stroke="{D}" stroke-width="3"')+r(13,17,38,26,M)+c(42,24,4,O)+pl("13,43 24,30 32,38 38,32 51,43",D)
I["Photo album"]=r(10,8,44,48,D,4)+r(14,8,4,48,M)+r(23,15,24,18,C,1)+c(35,24,4,O)+r(26,38,18,3,C)
I["Glass plate negative"]=r(14,10,36,44,S,2,'opacity=".9"')+r(18,14,28,36,"#2d4a74",1)+c(32,28,7,"#dfe9f5")+r(24,36,16,12,"#dfe9f5",6)+p("M15 12 L24 12 L15 22 Z","#fff",'opacity=".5"')
I["Film strip"]=r(6,18,52,28,D,2)+"".join(r(9+k*9,20,5,4,C,1)+r(9+k*9,40,5,4,C,1) for k in range(6))+r(10,26,12,12,S)+r(26,26,12,12,O)+r(42,26,12,12,S)
I["Lantern slide"]=r(8,14,48,36,D,2)+r(12,18,40,28,C)+c(32,32,10,S)+r(10,20,4,6,O)+r(50,20,4,6,O)
I["Film reel"]=c(32,32,24,D)+"".join(c(32+12*__import__('math').cos(k*1.047),32+12*__import__('math').sin(k*1.047),5,C) for k in range(6))+c(32,32,4,O)
I["Cassette tape"]=r(6,16,52,34,D,4)+r(12,20,40,14,C,2)+c(22,27,5,D)+c(42,27,5,D)+c(22,27,2,O)+c(42,27,2,O)+pl("16,50 20,40 44,40 48,50",M)
I["Reel-to-reel tape"]=c(20,30,14,D)+c(44,30,14,D)+c(20,30,4,C)+c(44,30,4,C)+ln(20,44,44,44,O,3)+r(10,48,44,8,M,2)
I["Vinyl record"]=c(32,32,26,D)+c(32,32,20,"none",f'stroke="{M}" stroke-width="1"')+c(32,32,14,"none",f'stroke="{M}" stroke-width="1"')+c(32,32,9,O)+c(32,32,2,C)
I["Phonograph"]=r(10,42,30,14,D,2)+c(25,42,13,M)+ln(36,40,44,26,D,3)+p("M42 28 L56 6 Q60 22 50 34 Z",O)+c(25,42,2,C)
I["VHS tape"]=r(6,18,52,30,D,3)+r(14,22,36,12,C,1)+c(22,28,4,D)+c(42,28,4,D)+r(18,38,28,6,O,1)
I["Floppy disk"]=r(10,10,44,44,D,3)+r(20,10,22,14,C)+r(34,12,5,10,D)+r(16,32,32,18,C,2)+r(16,32,32,4,O)
I["Compact disc"]=c(32,32,26,"#c8d6e8")+p("M32 6 A26 26 0 0 1 58 32 L32 32 Z",S)+p("M32 58 A26 26 0 0 1 6 32 L32 32 Z","#e7c9ef")+c(32,32,8,D)+c(32,32,3,C)
I["USB drive"]=r(20,6,24,14,C,1,f'stroke="{D}" stroke-width="2.5"')+r(25,10,5,4,D)+r(34,10,5,4,D)+r(16,20,32,38,D,6)+c(32,44,5,O)
I["Stereoview card"]=r(4,16,56,32,D,3)+r(8,20,22,22,C,8)+r(34,20,22,22,C,8)+pl("10,40 18,28 28,40",M)+pl("36,40 44,28 54,40",M)+c(24,26,3,O)+c(50,26,3,O)
# ---------- Books
I["Book"]=book()+r(24,18,20,5,C,1)+r(24,26,14,3,O)
I["Family record book"]=book(col="#6b3b2a")+r(24,16,20,26,C,1)+c(34,26,5,O)+ln(34,31,34,38,D,2)+ln(28,38,40,38,D,2)
I["Yearbook"]=book()+r(24,16,20,14,C,1)+p("M28 26 l6 -6 l6 6",f="none",extra=f'stroke="{O}" stroke-width="3"')+r(24,34,20,4,O)
I["City directory"]=book(col=M)+r(24,14,20,4,C)+"".join(r(24,22+k*6,20,3,C) for k in range(4))+r(48,18,4,6,O)+r(48,30,4,6,O)
I["Atlas"]=book()+c(34,30,11,S)+p("M28 24 q6 4 4 10 q6 2 8 -4",O)+c(34,30,11,"none",f'stroke="{C}" stroke-width="2"')
I["Minute book"]=book(col="#2c4a3e")+r(24,16,20,10,C,1)+lines(27,20,14,2,4,D)+c(34,38,6,O)+ln(34,38,34,35,C,1.8)+ln(34,38,37,39,C,1.8)
I["Catalog"]=book(col=O)+r(24,16,20,20,C,1)+r(27,19,6,6,M)+r(35,19,6,6,M)+r(27,27,6,6,M)+r(35,27,6,6,M)
I["Almanac"]=book()+c(30,26,6,O)+p("M38 20 a7 7 0 1 0 0 12 a5 5 0 1 1 0 -12z",C)+r(24,38,20,3,C)
# ---------- Tools & instruments
I["Typewriter"]=r(18,6,28,18,C,1,f'stroke="{D}" stroke-width="2"')+r(8,22,48,6,M,3)+pl("10,30 54,30 58,56 6,56",D)+"".join(c(14+k*6,38,2.2,C)+c(17+k*6,45,2.2,C) for k in range(7))+r(22,50,20,3,O,1)
I["Pocket watch"]=c(32,12,5,"none",f'stroke="{O}" stroke-width="3"')+c(32,38,22,O)+c(32,38,18,C)+ln(32,38,32,26,D,2.5)+ln(32,38,40,42,D,2.5)+c(32,38,2,D)
I["Compass"]=c(32,32,24,D)+c(32,32,19,C)+pl("32,15 37,32 32,49 27,32",M)+pl("32,15 37,32 27,32",O)+c(32,32,2.5,D)
I["Sextant"]=p("M10 52 L32 8 L54 52 Z",f="none",extra=f'stroke="{D}" stroke-width="3" stroke-linejoin="round"')+p("M10 52 A30 30 0 0 0 54 52",f="none",extra=f'stroke="{O}" stroke-width="4"')+ln(32,8,22,46,M,2.5)+c(32,8,4,D)+r(36,20,10,6,S,1)
I["Magnifier"]=c(26,26,17,D)+c(26,26,12,S)+p("M18 22 a9 9 0 0 1 8 -6",f="none",extra='stroke="#fff" stroke-width="2.5" opacity=".7"')+r(38,36,9,24,O,4,'transform="rotate(-45 42 48)"')
I["Fountain pen"]=r(28,4,8,34,D,3,'transform="rotate(35 32 32)"')+pl("40,42 47,52 49,60 42,55 36,46",O)+ln(43,51,40,47,D,1.5)+r(29,6,6,6,M,2,'transform="rotate(35 32 32)"')
I["Inkwell"]=pl("16,30 48,30 54,56 10,56",D)+r(22,22,20,10,M,2)+r(26,18,12,6,O,1)+r(14,50,36,3,C,1)+ln(40,20,56,4,C,2.5)
I["Rubber stamp"]=r(26,6,12,14,O,5)+r(29,20,6,12,D)+r(14,32,36,10,D,2)+r(10,44,44,6,M,1)+r(16,54,32,4,O,1)
I["Wax seal"]=p("M32 8 l6 5 7 -1 2 7 6 4 -3 6 3 6 -6 4 -2 7 -7 -1 -6 5 -6 -5 -7 1 -2 -7 -6 -4 3 -6 -3 -6 6 -4 2 -7 7 1 z",O)+c(32,34,13,"#d06d12")+p("M26 40 l6 -12 l6 12 M28 36 h8",f="none",extra=f'stroke="{C}" stroke-width="2.5"')
I["Scale"]=ln(32,10,32,52,D,3)+ln(12,18,52,18,D,3)+pl("4,34 20,34 12,18",'none',f'stroke="{M}" stroke-width="1.5"')+pl("44,34 60,34 52,18",'none',f'stroke="{M}" stroke-width="1.5"')+p("M4 34 a8 6 0 0 0 16 0z",O)+p("M44 34 a8 6 0 0 0 16 0z",O)+r(20,52,24,5,D,2)+c(32,10,3,O)
I["Lantern"]=p("M24 10 a8 8 0 0 1 16 0",f="none",extra=f'stroke="{D}" stroke-width="3"')+r(20,12,24,6,D,2)+r(22,18,20,30,S,3,'opacity=".6"')+ln(22,18,22,48,D,3)+ln(42,18,42,48,D,3)+p("M32 24 q6 8 0 16 q-6 -8 0 -16z",O)+r(18,48,28,8,D,2)
I["Telephone"]=r(14,32,36,22,D,4)+c(32,43,7,C)+c(32,43,2,D)+p("M8 22 q24 -14 48 0 l-2 8 -10 -2 0 -5 q-12 -4 -24 0 l0 5 -10 2z",O)
# ---------- Textiles & clothing
I["Quilt"]=r(8,8,48,48,D,2)+"".join(r(10+(k%4)*11,10+(k//4)*11,11,11,[C,O,S,M][(k+k//4)%4]) for k in range(16))
I["Hat"]=p("M4 44 q28 10 56 0 q-4 -6 -12 -6 l-2 -22 q-14 -6 -26 0 l-2 22 q-8 0 -14 6z",D)+r(18,32,28,5,O)
I["Uniform jacket"]=p("M20 8 l-14 10 4 40 h44 l4 -40 -14 -10 -12 8 z",D)+pl("20,8 32,30 44,8 32,16",M)+"".join(c(32,34+k*7,2.2,O) for k in range(3))+r(14,20,8,3,O)+r(42,20,8,3,O)
I["Flag"]=ln(12,6,12,60,D,3)+p("M13 10 q12 -5 22 0 t22 0 v24 q-12 -5 -22 0 t-22 0z",S)+p("M13 10 q6 -3 12 -2 v14 q-6 -1 -12 2z",O)+c(12,6,3,O)
I["Sampler"]=r(8,8,48,48,"#8a5a3a",3)+r(12,12,40,40,C)+"".join(pl(f"{18+k*8},22 {21+k*8},18 {24+k*8},22 {21+k*8},26",O) for k in range(4))+lines(18,32,28,3,5,M)+p("M26 46 l6 -5 6 5",f="none",extra=f'stroke="{D}" stroke-width="2"')
I["Boots"]=p("M14 8 h14 v34 h14 q8 0 8 10 v4 h-36z",D)+r(14,52,36,4,O)+lines(16,14,10,4,5,C,1.5)
I["Gloves"]=p("M20 58 v-20 l-6 -12 q-1 -4 3 -4 l5 8 v-18 q0 -3 3 -3 q3 0 3 3 v14 v-18 q0 -3 3 -3 q3 0 3 3 v18 v-14 q0 -3 3 -3 q3 0 3 3 v26 q0 8 -6 12 v4z",C,f'stroke="{D}" stroke-width="2.5" stroke-linejoin="round"')+r(20,52,20,6,O,1)
I["Ribbon badge"]=pl("22,36 18,60 26,54 30,60 32,38",O)+pl("42,36 46,60 38,54 34,60 32,38",M)+c(32,26,18,D)+c(32,26,12,C)+pl("32,18 34,24 40,24 35,28 37,34 32,30 27,34 29,28 24,24 30,24",O)
# ---------- Household
I["Teacup"]=p("M10 26 h36 v8 q0 14 -18 14 q-18 0 -18 -14z",C,f'stroke="{D}" stroke-width="3"')+p("M46 30 q10 0 8 8 q-2 6 -10 4",f="none",extra=f'stroke="{D}" stroke-width="3"')+r(6,50,44,4,D,2)+r(14,32,28,3,O)
I["Pitcher"]=p("M18 12 h22 l8 -4 -4 10 q4 6 4 18 q0 20 -16 20 q-16 0 -16 -20 q0 -14 2 -24z",D)+p("M44 22 q12 4 6 20 l-6 4",f="none",extra=f'stroke="{D}" stroke-width="3.5"')+r(18,30,26,4,O)
I["Bottle"]=r(26,4,12,6,O,1)+r(27,10,10,12,D)+p("M27 22 q-9 4 -9 14 v20 q0 4 4 4 h20 q4 0 4 -4 v-20 q0 -10 -9 -14z",D)+r(22,34,20,14,C,1)+r(26,38,12,3,M)
I["Oil lamp"]=p("M24 8 h16 l2 4 q4 6 0 14 l-2 2 h-16 l-2 -2 q-4 -8 0 -14z",S,'opacity=".6"')+p("M32 14 q4 6 0 10 q-4 -4 0 -10z",O)+r(26,28,12,4,D)+p("M16 34 q16 -8 32 0 q2 14 -8 16 h-16 q-10 -2 -8 -16z",D)+r(22,52,20,6,M,2)
I["Mantel clock"]=p("M8 56 v-24 q0 -24 24 -24 q24 0 24 24 v24z",D)+c(32,28,13,C)+ln(32,28,32,20,D,2.5)+ln(32,28,38,30,D,2.5)+r(18,46,28,4,O,1)
I["Key"]=c(18,32,12,O)+c(18,32,5,"#fff")+r(28,29,30,6,O,2)+r(46,35,4,8,O)+r(54,35,4,6,O)
I["Sad iron"]=p("M6 48 q0 -20 22 -24 h22 q8 0 8 8 v16z",D)+p("M18 24 q0 -14 14 -14 q14 0 14 14",f="none",extra=f'stroke="{D}" stroke-width="4"')+r(26,10,12,4,O,2)+r(6,48,52,4,M)
I["Radio"]=p("M8 56 v-28 q0 -20 24 -20 q24 0 24 20 v28z",D)+p("M14 46 v-16 q0 -14 18 -14 q18 0 18 14 v16z",C)+"".join(ln(20+k*6,22,20+k*6,46,M,1.5) for k in range(5))+c(22,51,2.5,O)+c(42,51,2.5,O)
I["Sewing machine"]=p("M10 22 h36 q8 0 8 8 v14 h-8 v-14 h-36z",D)+r(10,22,10,22,D)+r(36,44,4,8,M)+r(6,52,52,6,O,2)+c(26,30,4,C)+ln(38,52,38,44,C,1.5)
I["Chair"]=r(16,6,32,26,D,3)+r(20,10,24,18,O,2)+r(12,32,40,6,D,2)+ln(16,38,14,58,D,4)+ln(48,38,50,58,D,4)+ln(18,48,46,48,M,2.5)
# ---------- Personal
I["Medal"]=pl("22,4 32,22 42,4 36,4 32,12 28,4",S)+c(32,38,16,O)+c(32,38,11,"#d06d12")+pl("32,30 34,36 40,36 35,40 37,46 32,42 27,46 29,40 24,36 30,36",C)
I["Button"]=c(32,32,22,D)+c(32,32,16,M)+c(27,27,3,C)+c(37,27,3,C)+c(27,37,3,C)+c(37,37,3,C)+p("M20 18 a18 18 0 0 1 14 -6",f="none",extra='stroke="#fff" stroke-width="2.5" opacity=".5"')
I["Brooch"]=pl("32,6 52,24 32,58 12,24",O)+pl("32,14 44,26 32,48 20,26",S)+c(32,28,4,C)
I["Eyeglasses"]=c(18,34,11,S,f'stroke="{D}" stroke-width="3"')+c(46,34,11,S,f'stroke="{D}" stroke-width="3"')+p("M29 32 q3 -4 6 0",f="none",extra=f'stroke="{D}" stroke-width="3"')+ln(7,30,2,22,D,3)+ln(57,30,62,22,D,3)
I["Coin"]=c(32,32,24,O)+c(32,32,19,"#d06d12")+c(32,32,19,"none",f'stroke="{C}" stroke-width="1" stroke-dasharray="2 2"')+p("M26 40 v-16 h8 q6 0 6 5 q0 5 -6 5 h-8",f="none",extra=f'stroke="{C}" stroke-width="3"')
I["Banknote"]=r(4,16,56,32,"#3d7a5a",3)+r(8,20,48,24,"#cfe6d6",2)+c(32,32,8,"#3d7a5a")+r(12,24,8,5,O,1)+r(44,35,8,5,O,1)
I["Ring"]=c(32,40,16,"none",f'stroke="{O}" stroke-width="6"')+pl("32,8 40,16 36,24 28,24 24,16",S)+pl("32,8 36,16 32,24 28,16","#dff2fd")
I["Pocketknife"]=r(8,32,40,12,D,6)+pl("14,32 52,20 58,22 42,32",C,f'stroke="{D}" stroke-width="2"')+c(14,38,2.5,O)+c(42,38,2.5,O)
# ---------- Places & transport
I["House"]=pl("32,8 58,30 52,30 52,56 12,56 12,30 6,30",D)+r(18,34,10,10,C)+r(36,38,10,18,O)+r(42,12,6,12,D)
I["Courthouse"]=pl("32,6 58,20 6,20",D)+r(8,20,48,4,M)+"".join(r(12+k*10,26,5,22,C) for k in range(5))+r(6,48,52,8,D)+c(32,13,3,O)
I["School"]=pl("32,16 56,30 8,30",D)+r(10,30,44,26,M)+r(28,40,8,16,O)+r(14,36,8,8,C)+r(42,36,8,8,C)+r(28,4,8,12,D)+c(32,10,2.5,O)
I["Lighthouse"]=pl("24,56 28,20 36,20 40,56",C)+r(26,30,12,6,O)+r(25,44,14,6,O)+r(26,10,12,10,S)+pl("24,10 32,4 40,10",D)+r(16,56,32,4,D)+pl("38,12 60,6 60,20",'#fff','opacity=".5"')
I["Locomotive"]=r(14,24,30,20,D,2)+r(36,14,14,30,D,2)+r(39,18,8,8,S)+r(18,14,8,10,M)+pl("8,44 14,36 14,44",O)+c(20,48,7,O)+c(38,48,7,O)+c(20,48,2.5,D)+c(38,48,2.5,D)+r(6,54,52,3,M)
I["Ship"]=p("M6 38 h52 l-8 14 h-36z",D)+r(18,28,24,10,C)+r(22,16,8,12,O)+r(34,20,6,8,M)+p("M2 58 q8 -4 15 0 t15 0 t15 0 t15 0",f="none",extra=f'stroke="{S}" stroke-width="2.5"')
I["Car"]=p("M6 44 v-8 q0 -4 4 -5 l8 -2 l6 -10 h18 l8 10 l6 1 q4 1 4 6 v8z",D)+pl("26,22 33,22 33,30 21,30",S)+pl("36,22 42,22 47,30 36,30",S)+c(18,46,7,C)+c(46,46,7,C)+c(18,46,3,O)+c(46,46,3,O)
I["Bicycle"]=c(14,42,11,"none",f'stroke="{D}" stroke-width="3"')+c(50,42,11,"none",f'stroke="{D}" stroke-width="3"')+p("M14 42 l12 -18 h16 l8 18 M26 24 l8 18 l8 -18 M24 18 h8",f="none",extra=f'stroke="{O}" stroke-width="3" stroke-linejoin="round"')+r(40,16,8,4,D,2)
I["Bridge"]=r(4,30,56,5,D)+p("M4 56 v-16 q14 -14 28 0 q14 -14 28 0 v16",f="none",extra=f'stroke="{D}" stroke-width="4"')+"".join(ln(10+k*11,30,10+k*11,22,M,2.5) for k in range(5))+p("M4 22 q28 -18 56 0",f="none",extra=f'stroke="{O}" stroke-width="3"')+p("M2 60 q15 -4 30 0 t30 0",f="none",extra=f'stroke="{S}" stroke-width="2.5"')
# ---------- Work & trades
I["Anvil"]=p("M8 18 h40 q10 0 12 6 h-14 q-4 10 -10 12 l4 10 h8 v6 h-36 v-6 h8 l4 -10 q-12 -4 -16 -18z",D)+r(12,18,30,4,M)+p("M50 8 l4 6 M44 6 l2 6",f="none",extra=f'stroke="{O}" stroke-width="2.5"')
I["Plow"]=ln(8,10,36,38,D,4)+ln(18,8,40,32,D,4)+p("M30 34 q14 2 26 16 l-6 6 q-12 -8 -24 -12z",O)+r(36,50,20,4,M,2)
I["Oil derrick"]=pl("32,4 46,56 18,56",'none',f'stroke="{D}" stroke-width="3" stroke-linejoin="round"')+"".join(ln(22.5-k*0+k*1.5,20+k*12,41.5-k*1.5,20+k*12,M,2) for k in range(3))+ln(24,24,40,56,M,1.8)+ln(40,24,24,56,M,1.8)+r(26,2,12,4,O)+p("M48 56 q2 -8 6 -12 q4 4 4 12z","#1b1f2a")+r(10,56,44,4,D)
I["Fishing net"]=p("M8 10 q24 6 48 0 l-8 44 q-16 6 -32 0z",'none',f'stroke="{D}" stroke-width="3"')+"".join(ln(12+k*8,12,18+k*5,54,M,1.2) for k in range(6))+"".join(ln(10,18+k*8,54,18+k*8,M,1.2) for k in range(5))+c(14,10,3,O)+c(32,13,3,O)+c(50,10,3,O)
I["Shovel"]=r(29,4,6,32,"#8a5a3a",2)+p("M24 4 h16 v6 h-16z",D)+p("M20 34 h24 v10 q0 14 -12 16 q-12 -2 -12 -16z",D)+r(24,36,16,3,O)
I["Cotton bale"]=r(10,16,44,34,C,4,f'stroke="{D}" stroke-width="3"')+"".join(r(10,22+k*10,44,3,D) for k in range(3))+c(20,10,5,C,f'stroke="{D}" stroke-width="2"')+c(28,8,4,C,f'stroke="{D}" stroke-width="2"')+r(12,50,40,6,O,1)
# ---------- Archive care
I["Archive box"]=r(8,20,48,36,"#b99a6b",2)+r(6,14,52,8,"#a3865a",2)+r(24,30,16,10,C,1)+r(27,33,10,2,D)+r(29,47,6,4,D,2)+r(44,24,6,6,O)
I["Folder"]=p("M6 16 h18 l4 5 h30 v33 h-52z",O)+p("M6 26 h52 v28 h-52z","#f6a656")+r(12,32,18,3,C)
I["Catalog card"]=r(6,14,52,36,C,2,f'stroke="{D}" stroke-width="3"')+r(6,14,52,8,S)+lines(12,28,40,4,5,M,1.8)+c(32,46,2.5,D)
I["Accession tag"]=p("M14 14 h30 l12 18 l-12 18 h-30z",C,f'stroke="{D}" stroke-width="3" stroke-linejoin="round"')+c(46,32,3,D)+r(18,24,20,4,O)+r(18,32,16,3,M)+r(18,38,12,3,M)+p("M49 32 q8 -12 12 -2",f="none",extra=f'stroke="{D}" stroke-width="2"')

CATS=[("Documents",["Letter","Envelope","Postcard","Telegram","Deed","Certificate","Diploma","Ledger","Diary","Scrapbook","Newspaper","Pamphlet","Ticket","Receipt","Bank check","Menu","Recipe card","Sheet music","Map","Blueprint"]),
("Photos and recordings",["Photograph","Photo album","Glass plate negative","Film strip","Lantern slide","Film reel","Cassette tape","Reel-to-reel tape","Vinyl record","Phonograph","VHS tape","Floppy disk","Compact disc","USB drive","Stereoview card"]),
("Books and bound volumes",["Book","Family record book","Yearbook","City directory","Atlas","Minute book","Catalog","Almanac"]),
("Tools and instruments",["Typewriter","Pocket watch","Compass","Sextant","Magnifier","Fountain pen","Inkwell","Rubber stamp","Wax seal","Scale","Lantern","Telephone"]),
("Textiles and clothing",["Quilt","Hat","Uniform jacket","Flag","Sampler","Boots","Gloves","Ribbon badge"]),
("Household",["Teacup","Pitcher","Bottle","Oil lamp","Mantel clock","Key","Sad iron","Radio","Sewing machine","Chair"]),
("Personal items",["Medal","Button","Brooch","Eyeglasses","Coin","Banknote","Ring","Pocketknife"]),
("Places and transport",["House","Courthouse","School","Lighthouse","Locomotive","Ship","Car","Bicycle","Bridge"]),
("Work and trades",["Anvil","Plow","Oil derrick","Fishing net","Shovel","Cotton bale"]),
("Archive care",["Archive box","Folder","Catalog card","Accession tag"])]
