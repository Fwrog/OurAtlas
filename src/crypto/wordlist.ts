/**
 * 生成口令用的词表：2262 个互不相同的汉语拼音双音节词（月亮 yueliang、海边 haibian、小猫 xiaomao……）。
 *
 * 选词的规矩：
 *  - 都是日常能念出来、想得起对应汉字的词，按拼音字母顺序排列；
 *  - 只用小写字母 a-z，不带声调、不含数字，也不用 ü（lü、nü 这类音节在键盘上有 v / u 两种打法，一律不收）；
 *  - 每个词恰好能拆成两个合法的拼音音节，长度 4 到 11 个字母；
 *  - 不包含 passphrase.ts 里的任何常见片段，所以生成的口令一定能通过强度检查。
 *
 * 熵（取词独立且均匀）：
 *  - 每个词 log2(2262) ≈ 11.14 位；
 *  - 默认 5 个词 ≈ 55.7 位；4 个词 ≈ 44.6 位；6 个词 ≈ 66.9 位。
 * 配合 PBKDF2 的 60 万次迭代，5 个词的口令以每秒一万次尝试（一块高端显卡的量级）穷举一半空间需要九万年左右。
 *
 * 增删词条后请同步更新上面的数字（wordlist.test.ts 会核对）。
 */
const RAW = `
aihao aihu aiji airen aixin anchun anhui anjing anning anpai anquan anxin anzhuang aomen baba baicai baifang baige
baihe baihua baijiu bailu baimao baise baishu baitang baitian baitu baixiong baixue baiyang baiyin baiyun baizhi
baizhou bajiao bandao banfa bangqiu bangwan bangzhu banjia banli banma baochi baocun baogao baoguo baohu baoman
baoshi baota baotang baozhi baozi bashi baxi beibao beifang beifen beifeng beiji beijing beike beisong beixin beizi
benpao benzi bianfu bianhua bianji bianju bianlun bianpao biaoda biaoge biaoqing biaoti biaoyan biaoyang bieshu
bihai bihe bihu biji bimao bingchuan bingdiao binggan binggun binghua bingkuai bingshan bingshui bingtang binguan
bingxiang bingyuan bisai bizi bobo bocai bofang bohe bolan bolang boli boluo bozhong bozi buding caidai caidao
caifeng caihong caipan caiqi caise caiyuan caizhai candou cangku cangshu canguan canjia canjin canju canlan canting
canzhuo caochang caodi caomao caomei caoping caowu caoxi caoyu caoyuan celiang chabei chaguan chahu chahua
changcheng changchun changdeng changdu changge changjiang changjing changku changlang changpao changpian changsha
changshi changyi chanzi chaocai chaofan chaomian chaoshi chaoshui chaoxi chashu chatou chatu chaye chayuan chazi
chenfeng chengbao chengdu chenggong chengguo chengji chengken chengnuo chengse chengshi chengshu chengxin chengxu
chengyu chengzhang chengzi chenshan chentu chenxi chepiao chezhan chidao chifan chilun chitang chizi chongdian
chongfeng chonglang chongpei chongqing chongshi chongyang chongzu chouti chuanbo chuanfan chuangdan chuanghu
chuanglian chuangpu chuangtai chuangzao chuanpiao chuantong chuantou chuanwei chuanyi chuanzhang chuanzhi chuban
chucao chufa chufang chuizi chunfen chunfeng chunjie chunjuan chunlian chunri chuntian chunyu chushi chushu chutou
chuxi chuxia chuxian chuyi cidian cipan ciqi citie ciwan ciwei ciyu congming congqian congrong cuiniao cunzai
cunzhuang daan dacong dafang dafeng dahai dahan dahe daishu daiyu daizi dakai dali dalian dalou dalu damen dami
danche danchun dangao danmai daoda daoli daolu daotian daoxie daoyan daoyou daoyu daozi dapai daqi daqiao daqiu
daren dasao dashan dashu dasuan dating daxiang daxiao daxue dayan dayi dayu deguo dengdai dengguang denglong dengpao
dengshan dengta dengzi dianchi diandeng dianfen dianhua dianji dianli diannao dianshi dianti diantou dianxian
dianying dianyuan diaoqiao diaosu diaoyu diban didi diezi difang dili dimian dingli dingxiang dingzi diqiu ditan
ditie ditu dizhi dizi dongbei dongfang dongfeng donggua dongguan donghua dongnan dongri dongtian dongting dongwu
dongxi dongxue dongzhi dongzuo doufu doujiang doujiao doupi douya duanku duanlian duanpao duanwu duanxin duiyou
dujuan dushu dute duzhe duzi emei erduo erhu erhuan erji erzi fabiao fabu faguo faka faming fanchuan fandian
fangbian fangfa fangfei fangjian fangniu fangwei fangxiang fangxin fangyang fangzi fanhua fanqie fanrong fanwan
fanwei fanyi fanzhuo faxian fayan fayang fazhan feichuan feicui feiji feixiang feizao fenbi fendou fenfang fengche
fengfu fenghuang fengjing fengli fengling fengman fengmi fengmian fengsha fengshan fengshu fengsu fengye fengzheng
fenlan fense fensi fenxiang fenzhong fenzi foshan fubiao fujian fujin fumu fuping fuqi furong futou fuwu fuxi fuzhi
fuzhou fuzhu gaibian ganbei gandong ganen gangbi gangkou gangqin gangtie ganji ganjing ganjue ganqing gansu ganxie
ganzao ganzhe gaoda gaodu gaoliang gaolou gaoshan gaotie gaoxing gaoyuan gebi gebo geci gege gengxin gequ geshou
gezi gongbu gongchang gongdian gongji gongjiao gongke gonglu gongqiao gongren gongshi gongxian gongyu gongyuan
gongzuo gougou gouhuo goutong gouwu gouxiong guancha guandian guangcai guangchang guangdong guanggao guanghua
guanghui guangjie guangmang guangming guangnian guangrong guangxi guangxian guangyin guangzhou guanjun guanxin
guanying guanzhong guanzi guazi gucheng gudian gugong gugu guihua guilin guipi guishu guiyang guizhou gujie gulao
guli gulou guochan guocheng guodao guodong guoduan guogai guojia guojiang guoqing guoqu guoshi guoshu guotie guoyuan
guozhi guozi gushi gushou gutou guwan guxiang guyu guzhang guzhen guzheng haian haiba haibao haibian haidai haidan
haidao haidi haifeng haigui haikou hailang hailuo haima haimian hainan haiou haishen haitan haitang haitun haiwan
haixia haixian haixiang haixing haiyan haiyang haizhe haizi hanbao handai handong hangban hanghai hangtian hanguo
hangxian hangxing hangzhou hanjia hanlu hanxiao hanzi haochi haokan haoma haoqi haoting haowan haoyun hean hebei
hebian hecha hechang hefan hefei hefeng hegu hehua heiban heidou heimao heise heixiong heiye helan heliu hema hemu
henan heping heqi heshan heshui hetan hetao hexian hexie heye hezi hezuo hongbao hongcha hongdou hongjiu hongqi
hongse hongshan hongshao hongsheng hongshu hongtang hongye hongzao houbei houdai houdao houdu houmian houtian
houyuan houzi huaban huabao huabi huabing huabu huace huacha huachuan huadian huaduo huafen huahai huahua huainian
huaishu huajia huajiao huakuang huali huamao huamei huangdou huanggou huanggua huanghe huanghun huangjin huangli
huangniu huangse huangshan huangye huangyou huanjing huanle huanman huanxi huanying huapen huaping huarui huashan
huasheng huatan huati huatong huaxiang huaxue huayuan huazhou huazhuang hubei hubian hudie huida huifu huihua
huihuang huijia huilang huise huishou huitou huitu huixing huiyi hujiao huli hunan huncai hunli hunsha huntun huoba
huoban huochai huoche huoguang huoguo huohua huoji huojian huomiao huopo huoshan huotui huoxing huoyan hupo hushi
hushui hutong huxi huzhao jiaban jianbang jianbing jiancha jianchi jiandan jiandao jianding jiangbei jianghe jianghu
jianghua jiangnan jiangpai jiangshui jiangsu jiangtai jiangu jiangxi jiangyou jiankang jianmei jianmian jianpan
jianqiang jianshe jianshen jianyi jianying jiaoao jiaoche jiaodai jiaohua jiaolian jiaoliu jiaoshi jiaoshou jiaoshui
jiaotang jiaoya jiaoyu jiaozhi jiaozi jiaqi jiaren jiating jiaxiang jichang jicheng jidan jide jidong jiedao jieguo
jiejie jiejue jieli jiemei jiemu jieqi jieri jieshao jieshi jiewei jiezhi jiezou jifeng jihua jihui jijian jijie
jilin jimu jinan jinbu jingcha jingdian jingdu jingji jingju jingli jingse jingshen jingxi jingyan jingyu jingzhe
jingzhi jingzi jinian jinnian jinniu jinqiu jinse jinshu jintian jinxing jinyu jipiao jirou jishu jisuan jita jitang
jiuba jiubei jiucai jiudian jiujiu jixiang jixin jixu jiyi jiyin jizhe jizhi jizhu juchang jueding juese juexin
juhua juhui juli junma junren juxie juzhong juzi kache kafei kaiche kaifeng kaiguan kaihua kaishi kaishui kaitou
kaixin kanfa kanhai kanshu kanxi kaochuan kaola kaorou kaoshi kaoxiang kaoya kaoyu keai keben keche kecheng kedou
kefu kekao kele kenqie keren keti keting kexue kezhan kezhuo konglong kongqi kongque kongtiao koudai kouhong kouqin
kouzhao kuaican kuaidi kuaihuo kuaiji kuaile kuaisu kuaizi kuandu kuangshi kuangye kuanhou kuankuo kuanrong kugua
kunchong kunlun kunming kuoda kuzi laba labi lachang lajiang lajiao lalian lamian lanche langan langdu langhua
langman lanhua lanmei lanqiu lanse lantian lanzhou lanzi laoban laodian laogu laohu laojia laojie laolao laoren
laoshi laoshu laowu laoye laoying larou lasa layue lazhu leida leisheng leiyu liandao liangcai liangfen liangfeng
liangmian liangpi liangshuang liangtai liangting lianhua lianjia lianjie lianou lianpen lianpeng lianren lianxi
lianzi liaoning liaotian lichun lidong lieren lifa lijiang lijie liliang limao limian lingchen lingdai lingdang
linghuo lingli lingqiao lingshi lingyang linhai linju liqiu lishi lishu liuchuan liulan liulian liushu liuxing liwu
lixia lixiang liyu lizhi lizi longtou longxia longyan loushang louti louxia lubian lubiao ludeng luhui lukou
lunchuan lunwen lunzi luobo luosi luotuo luoyang luoye lushan lushui luwei luxian luxiang luyin luying mabu mache
mahua maicai maishu maitian majiang mala malu mama manao manbu mangguo mangzhong manhua mantou manzu maobi maojin
maomi maoniu maosheng maoxian maoyi maozi maque matou mayi meiguan meigui meiguo meihao meihua meijing meili meiman
meimao meimei meimiao meishu meitan meiyu menba mengxiang menkou menling menpiao menqian mianao mianbao mianfen
mianguan mianhua mianji miantiao mianyang midu mifan mifeng mijiu mimi mingbai mingliang mingmei mingnian mingpian
mingqi mingren mingsheng mingtian mingxing mingyue mingzhu mingzi minjian minjie minsu mishu mixian miyu miyue mogu
mojie moli moqi moshu moshui motuo mubiao muchang muchuan mudan mudeng muer mugua muhou muji mujiang mulan mulu
muqiao mutou muwu muxiang muxing muzhuo naicha nailao nainai nainiu naixin naiyou nanchang nanfang nanfeng nangua
nanhai nanji nanjing nanning naozhong nengliang nengyuan niandai niangao nianhua nianqing niaolei ningbo ningjing
ningmeng ningxia nitu niukou niunai niurou niuzai nongchang nongmin nongyu nuanchun nuanfeng nuanhuo nuanxin nuli
nuowei paifang paigu paiqiu paizhao pangbian pangxie panyan panzi paobu paoche paodong paopao pashan peiban peigen
peijue pendi pengyou penquan piaochong piaofu piaoliang pidai pifu pige pijiu pincha pindao pingan pingchang pingguo
pinghe pingjing pingmu pingpang pingtan pingwen pingyuan pingzi pintu pinyin pipa piqi pisa pixie poyang pubu puke
pusu putao putong qianbao qianbi qiangbi qiangjiao qiangtou qiangwei qianjing qianmian qianniu qianshou qianshui
qiantian qianting qianxu qianyuan qianzheng qiaoliang qiaomiao qiche qichuang qidai qidian qidong qiecai qiezi qigan
qilai qilin qima qimiao qincai qingcai qingcao qingche qingchen qingchu qingchun qingdan qingdao qingfeng qinghai
qingjiao qingjie qingke qingkong qingliang qingming qingnian qingse qingshan qingshuang qingsong qingtai qingtian
qingting qingtong qingwa qingxiang qingxin qingxu qingying qingzheng qingzhu qinjin qinmi qinqi qinqie qinqing
qinren qipao qiqiu qishui qite qiuchang qiufen qiufeng qiuling qiuqian qiuri qiutian qiuxie qiuyin qiuyu qixi qixing
qizi quanji quanjing quanshui qunian qunzi ranshao reai recai redai renao rencai renjian renlei renqi renqing renqun
rensheng renwu renxin renzhen reqing rexin rexue riben richu riji rili riluo riqi rizhi ronghua rongliang rongshu
rouchuan roudao rouqing rouruan rousong ruanjian ruidian ruishi ruyi saibei saiche saima saipao sanbu sanwen sanxin
sanya saoba secai senlin shafa shaguo shamo shancheng shancun shandian shanding shandong shanfeng shangchang
shangchuan shangdian shanghai shanghua shangmian shangren shangu shangwu shangyue shanhu shanhua shanji shanjiao
shanliang shanlin shanlu shanmai shanpo shanquan shanque shanshuo shanxi shanyang shanyao shanzha shanzi shaobing
shaokao shaomai shaonian shaoxing shaoyao shaozi shaqiu shatan shayu shazi shehui sheji shejian shemen shendu
shengcai shengdan shengdiao shenghuo shengji shengjiang shengming shengri shengtai shengwu shengxia shengxiao
shengyin shengzhang shengzi shenhua shenmi shenqi shenqing shenshou shenti shenyang shenye shenzhen sheshou shetou
sheying shichang shidai shidu shige shiguang shijian shijie shike shiliu shipin shiqi shiqiao shiren shishang
shitang shitou shiwu shiyan shiye shiyou shizhong shizi shoubiao shoucang shoudian shouge shouhu shouhuo shouji
shoupa shoushi shousi shoutao shouwan shouzhang shouzhi shouzhuo shuaiqi shuangjiang shuangye shuangyu shuangzi
shuaya shubao shuben shubiao shuchu shudian shufa shufang shufu shugan shugen shuguang shugui shuhua shuicao shuiche
shuichi shuidi shuiguan shuihu shuihua shuijiao shuijing shuiku shuili shuimu shuini shuiniu shuiping shuita
shuitong shuixian shuixing shuiyi shuizhu shujia shuju shulin shumu shunfeng shunxin shuohua shuoming shuqian shuru
shushu shutiao shuxin shuxue shuye shuzhi shuzhuang shuzi sichou sichuan sidai sigua siji sikao simiao sinian
songguo songli songshu songzhen songzi sousuo suanla suannai suantian sucai sudu suidao suiyue suliao sunzi suotou
sushe suzhou taideng taidu taifeng taiguo taihu taiji taikong taiqiu taishan taitou taiwan taiyang taiyuan tangcu
tangguo tangmian tangshao tangyuan tanhuang tansuo tanxin tanzi taoci taoguan taohua taolun taoshu taozi teshu
tiancheng tiandian tiane tiangua tianjin tiankong tianmei tianmi tianniu tianping tianqi tianshan tiantan tianxie
tianye tianzhen tiaogao tiaoqi tiaosan tiaosheng tiaoshui tiaowu tiaoyuan tiaoyue tiaozhan ticao tiehe tiejiang
tielu tiexiang tiexin tigao tiji tingge tingyu tingyuan tingzhong tiqin tiqiu tiwen tixing tiyu tizi tongban tonghua
tongnian tongshi tongxin tongxue tongzhi toufa toulan tuanju tuanyuan tudi tudou tuoba tuoniao tuoxie tupian tuxing
tuzi waigong waimian waipo waitao wancan wancheng wandou wanfan wanfeng wangluo wangqiu wangsheng wangzhan wanju
wankuai wanmei wannian wanqiu wanshan wanshang wanxia wanzheng wanzi wapian wawa wazi weidao weidu weifeng weiji
weijin weilai weiqi weiqun weisheng weixiao weixing weiyu weizhi wendai wending wendu wenhe wenhou wenhua wenjian
wennuan wenqing wenquan wenrou wenti wenzhou wenzi woniu woshi woshou wucan wudao wuding wufan wugui wuhan wuhou
wuli wuqi wushu wutai wutong wuwai wuxi wuya wuyan xiaba xiagu xiamen xiamian xiandai xiangai xiangban xiangcai
xiangce xiangchang xiangcu xiangcun xiangfa xianggang xianggu xiangji xiangjiao xiangju xiangkuang xiangla xianglian
xiangnian xiangnong xiangpi xiangqi xiangsheng xiangshi xiangshou xiangshui xiangsi xiangtian xiangxiang xiangxin
xiangyu xiangzao xiangzi xianhua xiannen xianyan xianyu xianzai xiaocao xiaochi xiaochuan xiaodian xiaogou xiaoguo
xiaohai xiaohan xiaohe xiaohou xiaohua xiaoji xiaolu xiaoma xiaomai xiaoman xiaomao xiaomi xiaoniao xiaoniu xiaoqiao
xiaorong xiaoshi xiaoshu xiaoshuo xiaotu xiaowu xiaoxi xiaoxia xiaoxiang xiaoxiong xiaoxue xiaoya xiaoyang xiaoyu
xiaozhang xiaozhen xiaozhu xiaqi xiaren xiari xiatian xiawu xiaxue xiayu xiazai xiazhi xibao xibei xierou xiexin
xiezi xifan xifang xifeng xigai xigua xiguan xihu xihuan xiju xila xilian xiliu xinan xindong xinfeng xingcheng
xinge xingfen xingfu xingge xingguang xingkong xingli xingming xingqi xingqu xingren xingshu xingwang xingwei
xingxing xingzhuang xingzi xingzuo xining xiniu xinjian xinjiang xinlang xinli xinnian xinniang xinqi xinqing xinren
xinshang xinsheng xinshi xintiao xinwen xinxi xinxian xinxin xinyi xinying xinyuan xinzang xiongdi xiongkou xiongmao
xique xishou xishu xishuai xitang xiugai xiuli xiuxi xiwan xiwang xixin xiyang xiyi xiyue xizang xizao xuanbu xuanli
xuanwo xuanze xuanzhuan xuedi xuegao xuehua xuejing xueqiao xueqiu xueren xueshan xuesheng xuetian xuewen xuexi
xuexiao xueyuan xuezi xunsu xunzhao xuzhou yachi yadan yagao yanchong yanchu yangcong yangguang yangliu yangmao
yangmei yangrou yangshu yangtai yangyu yangzhou yanhua yanhuo yanjiang yanjing yanli yanliao yanque yanre yanse
yanshen yanshi yanwu yanyuan yanzi yanzou yaodai yaodian yaoguo yaokong yaoqing yaoshi yaoyuan yashua yazi yeban
yecan yecao yeguo yehua yejing yema yese yetu yexiao yeya yeye yeying yezhu yezi yifu yigui yihou yijian yinchuan
yindu yingguo yinghua yinghuo yingpan yingtao yingwu yingxiang yingyu yingyuan yingzi yinhang yinhe yinse yintian
yinxiang yinxing yinyue yisheng yishu yiwei yiyuan yizi yongbao yongchi yonggan yongmeng yongqi yongxin youbian
youbing youhao youju youlan youmei youpiao youqu youtiao youting youxi youxian youxiang youya youyi youyong youyu
youzha youzi yuandan yuanfen yuangong yuanjing yuanman yuanwang yuanxiao yuanyang yuanye yuanyin yuanzi yuanzu
yuchuan yudi yuebing yueding yuefen yueguang yuehui yueliang yuenan yuer yuese yufu yugan yugang yugou yuhou yuji
yujia yukuai yulan yulei yumi yuncai yundong yunduo yunhai yunnan yunqi yunque yuqi yurou yusan yushi yushui yutang
yutian yutou yuwan yuwang yuwen yuxi yuyan yuyi yuzhou zaji zanmei zaocan zaochun zaofan zaoshang zaoshu zaotai
zaozi zazhi zengjia zhaguo zhaji zhangpeng zhangshu zhangyu zhanlan zhanli zhantie zhaogu zhaolu zhaopian zhaoxia
zhejiang zhenban zhencang zhencheng zhengguo zhengjie zhengli zhengqi zhengque zhengwu zhengyan zhengyue zhengzhi
zhengzhou zhenqing zhentou zhenxi zhenxian zhenxin zhenyu zhenzhi zhenzhu zhibei zhibo zhichi zhichuan zhidai zhidao
zhihe zhihui zhiji zhijia zhijin zhiliao zhima zhishi zhitiao zhiwu zhixiang zhiye zhiyin zhizhu zhizi zhizuo
zhongdian zhongguo zhongjian zhongli zhongliang zhonglou zhongnian zhongqiu zhongshu zhongwu zhongxue zhongyao
zhongyuan zhongzhi zhongzi zhoumo zhuangguan zhuangli zhuangxiu zhuanshen zhuantou zhuanxin zhuanye zhufan zhufu
zhuhai zhuhe zhujue zhulan zhulin zhulou zhunbei zhunque zhuobu zhuozi zhuren zhurou zhusun zhuxi zhuye zhuyi zhuzi
zicai zidian zihao ziran zise ziteng zixin ziyou ziyuan zizai zongse zongzi zoulang zoulu zuanshi zuiba zunzhong
zuobian zuobiao zuoche zuofan zuojia zuoke zuotian zuowen zuoxia zuoye zuozhe zuqiu zuxian
`;

/** 词表本身。顺序固定，不要在运行时修改。 */
export const WORDS: readonly string[] = Object.freeze(RAW.trim().split(/\s+/));
