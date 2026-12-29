// Accounts that exist to test software, not to publish real work. Their
// records stay reachable at their addresses, but Explore and its search
// leave them out (the account pickers keep them), their pages ask search
// engines not to index them, and the sitemap skips them (README, spike
// finding 8: the app chooses its slice of the network).
//
// Reviewed like code: add a DID with a comment that says why it is a test
// account. Built on 2026-12-16 from the Hypercerts API (every account with a
// profile, organization or record in the index) and each test server's list
// of repositories; find-test-server-accounts.mjs, next to this file, prints
// the test servers' accounts that have appeared since. Accounts that are real
// but published a test record or two are not listed.
import "server-only";

import type { Did } from "@/lib/records/identifiers";

// upstream: api-quality-filtering
export const TEST_ACCOUNTS: ReadonlySet<Did> = new Set<Did>([
  // The Hypercerts indexer's end-to-end tests, which publish activities here
  // 100 to 300 a day (5,133 of the 6,538 indexed activities on 2026-12-16).
  "did:plc:mybak52h5b2aobvn6vvgvzep", // hyperindex-tester.dev.certified.app: "hyperindex e2e tester"

  // Every account on Certified's development and test servers
  // (dev.certified.app, pds1.test.certified.app, epds1.test.certified.app,
  // pds-eu-west4.test.certified.app) that has records in the index, by handle.
  "did:plc:io6ums2ukxwqbqhqjtqvgxdp", // 0d2p91.dev.certified.app
  "did:plc:giwanmtg63xpnuq4xv25kueg", // 0gl4ad.dev.certified.app
  "did:plc:4wbdc4ll4kgkinbqrlrhi7ne", // 0otx10.dev.certified.app
  "did:plc:4fboaeklbdyozqyoyfqa7wbo", // 103b2r.dev.certified.app
  "did:plc:twnilomgtcgdgkaf54po72i5", // 10lmjm.dev.certified.app
  "did:plc:hdee5evpaoxrcwnysiyuglby", // 11896n.dev.certified.app
  "did:plc:6rbhhuxtwgmuyyvfbm3m3skg", // 11bdwk.dev.certified.app
  "did:plc:zg3mc5yyzql565vqzwu5ugku", // 11kuew.dev.certified.app
  "did:plc:3gtgd2rwslkql3qlm7bxzqko", // 12961w.dev.certified.app
  "did:plc:hzxzv6ir5hvpfqclcfvkevoy", // 12htp2.dev.certified.app
  "did:plc:lmw3na7yww57x3pdzh3llx4j", // 12pctu.dev.certified.app
  "did:plc:ltqygg5taz3voocndpzoixx5", // 13kwqq.dev.certified.app
  "did:plc:eyu6zfugazu7r43uuc7346ez", // 143q70.dev.certified.app
  "did:plc:kd3foin3pqlsgtfe6frsrnzz", // 144hpg.dev.certified.app
  "did:plc:gvtn5nezxytr4ttc6egdlrln", // 14ddej.dev.certified.app
  "did:plc:thterwdoq7kv5zup6cgxqp5g", // 14vbp8.dev.certified.app
  "did:plc:5uvzkevrs4ab65e3nsnbxhop", // 14zvlo.dev.certified.app
  "did:plc:cgz55wipudy2de7kpy7jwfce", // 154m9w.dev.certified.app
  "did:plc:7cwzsrjuypxf7hi3zd33gmgo", // 15egl0.dev.certified.app
  "did:plc:rqfbyls2bxj3xexym2rmtepq", // 15r967.dev.certified.app
  "did:plc:ujieiykdywinkfwygqxpzrgb", // 15zjtr.dev.certified.app
  "did:plc:l7iaw4k6oo5bpnailptlmahz", // 161ui1.dev.certified.app
  "did:plc:o3k44y5wlqa5drqaday7q7mn", // 16i9ah.dev.certified.app
  "did:plc:umyhi3ader5z2t6mxt5a5lkg", // 17r461.dev.certified.app
  "did:plc:5fdwwxjduzjierfoilmkovlf", // 18rhg1.dev.certified.app
  "did:plc:razwcw34a6aw424jhy7atevd", // 18u5k9.dev.certified.app
  "did:plc:ennbyfa6tb4pvaxijtilrtej", // 19aouo.dev.certified.app
  "did:plc:pu2uh3t6uag4bgcy3jusfaj3", // 19etdi.dev.certified.app
  "did:plc:iuniajdrf6x5mhme3yw5vqcq", // 19jqlj.dev.certified.app
  "did:plc:hl3xpv6u2uuwpp6az2ptrp2v", // 19kj0a.dev.certified.app
  "did:plc:5cdcmdz56euomc5bpfcf2lrr", // 19vt52.dev.certified.app
  "did:plc:axowo6n2sal37rcwnajnsbdj", // 1a91kt.dev.certified.app
  "did:plc:r65tk3qarqackryqm2l4efkf", // 1adbrm.dev.certified.app
  "did:plc:xgorkuhqakmufvgbc7kxcplh", // 1am5q2.dev.certified.app
  "did:plc:bmkol6xhf4lifr5sxkw746wt", // 1c9xan.dev.certified.app
  "did:plc:5wgp5icw735mxgxd3smjckxt", // 1d2nwj.dev.certified.app
  "did:plc:lgwrnsrinid7lx4fkynj7srm", // 1dcqfc.dev.certified.app
  "did:plc:wzbxzacolmjpazjmsws5h25v", // 1dwnta.dev.certified.app
  "did:plc:wtdpwfe7r6kwuqvkz5elv55k", // 1e6q2w.dev.certified.app
  "did:plc:e6h4hu33vfxa2vqvofqsmgvl", // 1emuxq.dev.certified.app
  "did:plc:dgwi4wv4gckocgjiebrhf6go", // 1fo98w.dev.certified.app
  "did:plc:vq6c2gfrv2fjntizt77hlfaz", // 1fpegk.dev.certified.app
  "did:plc:xba3tahxtuwh6bbmqwprtofk", // 1ftcpm.dev.certified.app
  "did:plc:vfnyimgmkuj3nu5xv3t7dkyz", // 1gsedw.dev.certified.app
  "did:plc:hx4yhjwuwgb7l6pcsfezag62", // 1gsqhi.dev.certified.app
  "did:plc:x6hkkopndemxrybd2apc3bsj", // 1h0dqm.dev.certified.app
  "did:plc:h4wpfa5t62wqzxfgzqpncswc", // 1hrlfn.dev.certified.app
  "did:plc:d22tp3tgcrnrvpx5ddlox3lv", // 1i19od.dev.certified.app
  "did:plc:evtfz2726dhmdqycpqegm3zr", // 1iwn7b.dev.certified.app
  "did:plc:flutrwhcuoqs6eua5q27gpxk", // 1k12rj.dev.certified.app
  "did:plc:amyzsnvoxvzt4qqn3m3f3x5f", // 1ke2s1.dev.certified.app
  "did:plc:fv5mjpjxfbddkgflrohz3xdu", // 1keeln.dev.certified.app
  "did:plc:pg6lhvjwvjivubnmffzwctxy", // 1l47io.dev.certified.app
  "did:plc:zl5r2a5cmtpsgyueh4iergh5", // 1lo7as.dev.certified.app
  "did:plc:77itpouum2w74zjnkozin7bl", // 1lwhz3.dev.certified.app
  "did:plc:pksocv55prfdkv7xbgj5yjk2", // 1m6nh9.dev.certified.app
  "did:plc:ktv4lfskbprybtuyz3rnxvbu", // 1m7c0t.dev.certified.app
  "did:plc:azctliy26jmq73ljkxbbsvdn", // 1n4hcf.dev.certified.app
  "did:plc:ubysrumdzmu2lesny4d7nnzg", // 1nfk4y.dev.certified.app
  "did:plc:2ed3dtfck6oetuvdk2hsr6gs", // 1ou6xb.dev.certified.app
  "did:plc:h3fsj2ktgc72wi5su4r7ewok", // 1qu55j.dev.certified.app
  "did:plc:apbilex4injwno7osakpj3z3", // 1s868q.dev.certified.app
  "did:plc:lz7qlyyquxycoe2srzdnwjo4", // 1sgvs3.dev.certified.app
  "did:plc:xnetxireffulgxhancqc5u7v", // 1smkyp.dev.certified.app
  "did:plc:to63uv4jwrmpel6ebljmipkc", // 1sp213.dev.certified.app
  "did:plc:7snyoc7dc7lak6eyc566gtbb", // 1syqad.dev.certified.app
  "did:plc:n4zakksbqkebttfspldeeb4j", // 1szjth.dev.certified.app
  "did:plc:vjaqdsvv2blcjm2qryjzwpz4", // 1tidmi.dev.certified.app
  "did:plc:lzgpwqfw2rgxozjuo2qp2fgf", // 1u1ih4.dev.certified.app
  "did:plc:uachd25qrclgzknblm5ye5us", // 1uvkeh.dev.certified.app
  "did:plc:6tlyk7ekohhminekvferodrf", // 1uwepb.dev.certified.app
  "did:plc:kwvmked2ong424ywp44brgka", // 1vhreb.dev.certified.app
  "did:plc:kvk55uuhglbq3gio6ufarihf", // 1vnksl.dev.certified.app
  "did:plc:7agbzio6b3pswr5gro7vujk5", // 1vpt3i.dev.certified.app
  "did:plc:tyj7yxd3syowb5pekhxe4tnu", // 1w7hay.dev.certified.app
  "did:plc:w5uhgopwbzjbevsxf2fnlzfg", // 1wr7an.dev.certified.app
  "did:plc:ibgj4av2ri7qp4tqwnag66hk", // 1x4ex2.dev.certified.app
  "did:plc:jusk5wg7ecm3wo7lx4lgyq44", // 1xti6u.dev.certified.app
  "did:plc:ge7j7n4idez5cysimo7o6nc7", // 1xxr3p.dev.certified.app
  "did:plc:xngl75uqihhlho4ugoxqx6b5", // 22vr68.dev.certified.app
  "did:plc:nxk2ljk6rmj4gox3t7jc5zwv", // 2p15i1.dev.certified.app
  "did:plc:2n7n5ar5k4srrokin66weao3", // 30g9ua.dev.certified.app
  "did:plc:k6tfn52plxbzqahve6ianqij", // 31hxrx.dev.certified.app
  "did:plc:ocyeborhuwzn7b5yuv5yqr2v", // 3msiv7.dev.certified.app
  "did:plc:xp7vuol4nyly7kijezcww3l2", // 3vqqlo.dev.certified.app
  "did:plc:ztj6uqgimhutfiypp2q3jduc", // 51m48y.dev.certified.app
  "did:plc:quktsqj2xxlgzso26zhgno4n", // 54yl57.dev.certified.app
  "did:plc:b4vzgunuxd3mzir2qzez4kil", // 59m2sl.dev.certified.app
  "did:plc:c34uhv3n7mom6lj4edgbvuit", // 5klxkm.dev.certified.app
  "did:plc:sdlxyvkk5fzg7ovsy4gbd4kx", // 6v9zma.dev.certified.app
  "did:plc:x3pqgxbk6hyycr5ipqsex7vb", // 6vjx6r.dev.certified.app
  "did:plc:jvamepqtmird67mvkmm23qro", // 731wf7.dev.certified.app
  "did:plc:xgcr3xjpdu2xkzzpf7klkpu4", // 73cy20.dev.certified.app
  "did:plc:bgkaqzeqfwpzbnacsc4q6o3g", // 7pmpo3.dev.certified.app
  "did:plc:u2r26ebwq3nhfomgboeae3qy", // 899ns0.dev.certified.app
  "did:plc:bleutvopfcvl3qwnkmgizqcd", // 9acb4w.dev.certified.app
  "did:plc:f36a5dqlk2jgwwvdx4rlq4r3", // 9itlcy.dev.certified.app
  "did:plc:zcl4trvaesd2qitoelzctny5", // a7nwdr.dev.certified.app
  "did:plc:qhamp5qh2ssi74yewpqpbura", // acmesquared.dev.certified.app
  "did:plc:jq72a4m4b5rsljwj4tjovy65", // adam1.dev.certified.app
  "did:plc:yywrqy2xyf4vd3ipj2jgnmx6", // andean-highlands-t.dev.certified.app
  "did:plc:hdkktvoq3ycbq6ejyru6dtog", // apple.dev.certified.app
  "did:plc:54tmrpcefq636ofmg3slxboq", // atlantis.dev.certified.app
  "did:plc:c5lyajrqk223ymihjyhjrqxg", // b98deu.dev.certified.app
  "did:plc:qihw33o767bl3on7phgx65xb", // biome-trust.dev.certified.app
  "did:plc:k7ex7lspg7dkgqecswaaohkq", // blubbiblubb.dev.certified.app
  "did:plc:dv52zldrpnjvoadgunioqha4", // bosque-fractal.dev.certified.app
  "did:plc:eigyavgngbdiuehspv62nwdt", // bpumh0.dev.certified.app
  "did:plc:rr4725rlamasodietiauh5bd", // by-pass.dev.certified.app
  "did:plc:k3pz7osudm6csa5yvqb5kne2", // c0bepb.dev.certified.app
  "did:plc:ram4cd6oz26du3olra56ocnp", // cabarete-sostenibl.dev.certified.app
  "did:plc:ywn5fplah7gyi2c3if75pqer", // cc1pxe.dev.certified.app
  "did:plc:jzmczopiyg4zc4qtcyx5xa7m", // centre-for.dev.certified.app
  "did:plc:pxbisvzx366goyjylmmf4ldk", // cert-epds-demo-bb.dev.certified.app
  "did:plc:kmquiyesnwmarbth4vqdutzo", // certified-path-tes.dev.certified.app
  "did:plc:pme2pr2u27j42sj4phnr6c6a", // cgpggt.dev.certified.app
  "did:plc:gxikmuy4msamqxf2ckz7z5xb", // choose-empowerment.dev.certified.app
  "did:plc:q7dcxlua3teej5et5zu5626h", // common-unity.dev.certified.app
  "did:plc:yyxujvj6r4325tla6idf4mvi", // cortis-test.dev.certified.app
  "did:plc:czwuflc6bskh3f4wlnfmyov4", // cysdj6.dev.certified.app
  "did:plc:4z6b2axztagp5367vwsteqk4", // d49zor.dev.certified.app
  "did:plc:yd6atvtabkhturnmnze6m63y", // dadsdas.dev.certified.app
  "did:plc:shaxd3c27dueoleeygxjw2ff", // dddase123123123.dev.certified.app
  "did:plc:yc3m36wgbhcllozpjjitozvo", // demo-lition.dev.certified.app
  "did:plc:g5kjssgp4h6aefn6z6ztyuv4", // demo-org-bb.dev.certified.app
  "did:plc:2uq3fsnkq76ckz5om4jaxlgb", // disposable-e2-qbsm.dev.certified.app
  "did:plc:ijia5fgdf4etqtrr5b4tgxg7", // disposable-e2e-org.dev.certified.app
  "did:plc:zjytdevjsprzeddgbky4f4ev", // djimo.dev.certified.app
  "did:plc:javulhxlvqoyubgcs64fjtmw", // drk2el.dev.certified.app
  "did:plc:f55lvaqdsvu5po7soeywkroo", // dsv81c.dev.certified.app
  "did:plc:2p2v4uoum4suuppmos5zkw2s", // e2e-org-mqi0n8h4.dev.certified.app
  "did:plc:oog5ifxn4rl62civl2amtqro", // e2e-org-mqi0t7mj.dev.certified.app
  "did:plc:z6dr5z7okytj4tjtur474ayt", // e2e-org-mqi10wfz.dev.certified.app
  "did:plc:dihs3v7kdfy2f5btdgqs6orf", // e2e-org-mqi1zw07.dev.certified.app
  "did:plc:nnjxdq4tcoz3c5ampcqtem3q", // earth-repair-fund.dev.certified.app
  "did:plc:palltreojff53a54us4wvmed", // failcoin.dev.certified.app
  "did:plc:tz2v5r7gyhycrwy3e5zpeu7t", // farmers-unite-now.dev.certified.app
  "did:plc:c4msfac3rp6zkrlxo5sk6xdj", // fazenda-vida-bela.dev.certified.app
  "did:plc:6lb4c64uusu5yi4hsv72mhr7", // filecoin-foundatio.dev.certified.app
  "did:plc:fznf2q5mmc2tunz7srdwmyuy", // flxqy4.dev.certified.app
  "did:plc:3jlttjzadkubv34trkzsxwpp", // forest-protectors.dev.certified.app
  "did:plc:3xxajl7qchuapju3hdhnthrf", // fudi0d.dev.certified.app
  "did:plc:ygay4qwdgpzgbon4wn32r5nx", // gctr3v.dev.certified.app
  "did:plc:zfqqfa3egnm5uryeo3ik6rlr", // ghj4e7.dev.certified.app
  "did:plc:t3ecva2xh5n7vul5bkk5oswd", // gqivdz.dev.certified.app
  "did:plc:w5c76xiljoo3f7drlx447ked", // greatness-inc.dev.certified.app
  "did:plc:jgkcjxqmszber5slgn6i7juk", // green-eco-dreams.dev.certified.app
  "did:plc:ixkv7rdvdhg375tp2lc5oisk", // green-hope-fields.dev.certified.app
  "did:plc:ihbyxotahjmrq6po6rswdp44", // gs0854.dev.certified.app
  "did:plc:x4mkhplyjsfrwp6m6x5p3tap", // hwrdl5.dev.certified.app
  "did:plc:beniodueujry5mrwisrhqlgr", // inanitah-2.dev.certified.app
  "did:plc:dr7ln3hh3zcvytbhsyajgmf4", // inanitah-xbkx.dev.certified.app
  "did:plc:3bajnuu6qmumikvgsaba2e5f", // inanitah.dev.certified.app
  "did:plc:n6nxs6nbfgmoftet3imetomm", // iujz8s.dev.certified.app
  "did:plc:vhelunvb6ovup6p42ayancjd", // ixs1fe.dev.certified.app
  "did:plc:mxu5k2njxttsjrorqilsb3ch", // jqri9z.dev.certified.app
  "did:plc:2vo34p5d7glsqtwjiyuehduv", // karma-stretester.dev.certified.app
  "did:plc:lz4mgguwvudtsvb7gpsys4js", // karmas-test-o-1438.dev.certified.app
  "did:plc:gyrnhkvb4blyt6swcmsi6xo5", // karmas-test-org.dev.certified.app
  "did:plc:uw6k7bdgzxxxfstdulunt72f", // kd0zpz.dev.certified.app
  "did:plc:iwqdwz3wit3xkzsobmekbuis", // kukua-practical-pe.dev.certified.app
  "did:plc:6bkg4mhtrufkigfrccd3rxsz", // kuuuyi.dev.certified.app
  "did:plc:ebqp5qdp45x3fthvahoarave", // kzoeps.dev.certified.app
  "did:plc:llnotk4h3oatr7rpdpaxbjoh", // la-noisette.dev.certified.app
  "did:plc:r64lal5qescshyjagadr6cbc", // leavie.dev.certified.app
  "did:plc:jcfl6nzdshl3ujxwwbjkruj7", // lkdsi4.dev.certified.app
  "did:plc:47pal2rkr7q2344alc77eidk", // ma-earth-555e.dev.certified.app
  "did:plc:g47xvfpf44xvzdldneydcsyw", // ma-earth-dev-elcf.dev.certified.app
  "did:plc:rfyxbn6ixhybicbkxghb3zdm", // ma-earth-dev-platf.dev.certified.app
  "did:plc:upqs4m46ecbvgdxr6hobkaus", // ma-earth-dev.dev.certified.app
  "did:plc:neg4aoxnocrnijvjuocxusie", // ma-earth-k8b7.dev.certified.app
  "did:plc:27gcbmu24miczdug4ub2goe3", // ma-earth-r4fg.dev.certified.app
  "did:plc:gta6miav5coi2xduem6q65wy", // ma-earth-receipts.dev.certified.app
  "did:plc:hgyhwlcowkdy3ukzq4a5zbko", // ma-earth.dev.certified.app
  "did:plc:vc67jom4h33asxlcpjelglwa", // make-mars-gre-o18x.dev.certified.app
  "did:plc:lxeaaig7vzggkyyysmayamxq", // make-mars-green-ag.dev.certified.app
  "did:plc:6mditprgryhufiybcszlihyu", // mangaroa-farm-2xwv.dev.certified.app
  "did:plc:t72e3hj3cktiqoeef55eeolt", // mangaroa-farm-c1hw.dev.certified.app
  "did:plc:zatyxoo2mlomrkqonfxqxzjo", // mangaroa-farm-dnhh.dev.certified.app
  "did:plc:esii6pxi5pfnu7uel4gphsaf", // mangaroa-farm-jkv9.dev.certified.app
  "did:plc:42y2nxl4bw7ewbrdpy4fbv64", // mangaroa-farm-q78r.dev.certified.app
  "did:plc:xowxpo4helqy6pm6nj7kzld2", // mangaroa-farm-swmx.dev.certified.app
  "did:plc:fvhuamepgzymyxuzscyzwovu", // mangaroa-farms.dev.certified.app
  "did:plc:3524bcl3x4kpg6ra7sktupdm", // mujeres-fuertes-co.dev.certified.app
  "did:plc:niv3heeckuv3az7ukzrolb7a", // ngzr96.dev.certified.app
  "did:plc:h3qi6eedolp522raafh7spxo", // nkhnuu.dev.certified.app
  "did:plc:jsb3jugvs323zy2s5mg24o3o", // o7c7v5.dev.certified.app
  "did:plc:4x7dcenxc4wrorgwchz3yhj6", // ohyh3k.dev.certified.app
  "did:plc:dtzuy5jd5enqkp4c7sqnj232", // oneearth.dev.certified.app
  "did:plc:l2rwrdkf2swsqnlzhj7gh6tp", // opzso9.dev.certified.app
  "did:plc:yv5r6m52k7g7cyum2c6tkvq7", // org-2.dev.certified.app
  "did:plc:ldms73yy63najew2mc4ucclr", // org-ok62.dev.certified.app
  "did:plc:kxymqwc4sbqzsgswi5ioqqz2", // org-publishing.dev.certified.app
  "did:plc:2bktselohxbnm647cd35c2z5", // organization-59rc.dev.certified.app
  "did:plc:uf6ot2g2iwkjsmgzioixjexi", // p62t92.dev.certified.app
  "did:plc:fyrlmbsps2g3uyscaobgqb53", // pheuberger.dev.certified.app
  "did:plc:lwpgktnrn2hd5etmexz6mmpk", // philipp-final-bkhi.dev.certified.app
  "did:plc:rgn3xljhud4atwaiuu7pwhbs", // philipp-finalize-t.dev.certified.app
  "did:plc:luu7dit432pzgscydbvbfuje", // prkvkl.dev.certified.app
  "did:plc:5hkamb6t23u35sqklff3goll", // publish-org.dev.certified.app
  "did:plc:tvljxdkr53oewavicbcrcar2", // published.dev.certified.app
  "did:plc:f5kh26v4arubuin4m7b4hntl", // pyrenees-potatoes.dev.certified.app
  "did:plc:icbdtm5z3hddb26jo6op6qmy", // q90n65.dev.certified.app
  "did:plc:rpqnykbq6cfcdmkrjyavo4st", // qa-scope-test-8vpu.dev.certified.app
  "did:plc:pe5ctgnzqk2zdcppll7mjwdl", // qk4l5e.dev.certified.app
  "did:plc:2i7ywgqy2myxso4mh67hf733", // quinta-las-luzes.dev.certified.app
  "did:plc:jf7pw34kzv6bmtme2pizswut", // rao4g1.dev.certified.app
  "did:plc:clobkvuru6ody26fvpc545dp", // rifai-sicilia.dev.certified.app
  "did:plc:oq3xccqq2x4l23q4bx4wp7kj", // rrqoss.dev.certified.app
  "did:plc:4rabjgvpg3jlajh276sbwrfv", // rz003i.dev.certified.app
  "did:plc:irvkbjqvbrammfousvbgalkn", // s01r8c.dev.certified.app
  "did:plc:dwh5ilaig6xlsyzbiczhwpy3", // s4jhil.dev.certified.app
  "did:plc:6yzad5sednkybzkdnb62dbnx", // silvi-interop-demo.dev.certified.app
  "did:plc:4lrcwg3guqupmsgkwx6wtu2h", // slnbbt.dev.certified.app
  "did:plc:irml5gwky4ea3rw6i5btorzv", // snburc.dev.certified.app
  "did:plc:kznglt476pmm7345hp3sxk4v", // srcc1a8cf.dev.certified.app
  "did:plc:me3jgfnucs2yilmybo4auaul", // staging-org.dev.certified.app
  "did:plc:gx2nlodf6v7hv43sq4ynyose", // t9r0q9.dev.certified.app
  "did:plc:omilltjerqmqcthc5r7nfl2x", // taino-farms-2b1q.dev.certified.app
  "did:plc:vwvysqkhxphboae37uehdjwx", // terra-linda-n31d.dev.certified.app
  "did:plc:czewkxnjtrvldcchf6viu76s", // terra-linda-w6vd.dev.certified.app
  "did:plc:kkhsko33nlrgolgdtmc65bve", // terra-linda.dev.certified.app
  "did:plc:lwin5jivvnaeea63uvf3ismw", // terra-viva.dev.certified.app
  "did:plc:hfbh7vrvapmyoekyauvik4cp", // terraformatio-1jj1.dev.certified.app
  "did:plc:u2tryboy66wp72soyuqt4yxk", // terraformatio-4ehx.dev.certified.app
  "did:plc:yxmuie4uvd2tix57rlq5btxb", // test-4pga.dev.certified.app
  "did:plc:mrynsn2gjver6pfojlottnpw", // test-hillside-grow.dev.certified.app
  "did:plc:5e32fho7pca576pnkg4azyjk", // test-org-7ik8.dev.certified.app
  "did:plc:umdeh67kje7zyd77w4ef4y3o", // test-org-g371.dev.certified.app
  "did:plc:7pihzgzkgct4b34wtw5jyok4", // test-org-gy4p.dev.certified.app
  "did:plc:wudp4q5fmwnx435j3wcuuhig", // test-org-ifvc.dev.certified.app
  "did:plc:q2nu6oy36ggj2h7dmivwictv", // test-org.dev.certified.app
  "did:plc:cqy64cup6nxia4lpg3cljajg", // test-ownership.dev.certified.app
  "did:plc:6izqkfhr76bavgk45pdqrcww", // testing-org-hatm.dev.certified.app
  "did:plc:fofwvxu2fc7kw4shlll7e65x", // tgt602ba5a0.dev.certified.app
  "did:plc:wskhnfuea3qrnfxhjneeqbhb", // tgtc1a8cf.dev.certified.app
  "did:plc:uwzaysi3djxhsdfboxuymwck", // three-s-bees.dev.certified.app
  "did:plc:b6pgfxgpmivz7mlblhmusqnf", // treepediatrics.dev.certified.app
  "did:plc:ap4mu56svljqm245p24nfcjs", // unpublished-org.dev.certified.app
  "did:plc:74erskcujw5jfj23yradlgxe", // up-load-zsrm.dev.certified.app
  "did:plc:nvnn76kuu2w54yrlus5atfda", // us0vm2.dev.certified.app
  "did:plc:jsk66lctkx5btzqxbylewwzx", // vqz778.dev.certified.app
  "did:plc:tziocotc63hwbaftpcsk5teo", // w1nkxk.dev.certified.app
  "did:plc:fha7cthenew5hjd4ge4su7z3", // w2lwk6.dev.certified.app
  "did:plc:xdcpbttl33xwsqscrsms3ytv", // ws46lq.dev.certified.app
  "did:plc:pbwdyvz5d2o4zoshnry7cbem", // x42us3.dev.certified.app
  "did:plc:xbovcaaxrfd43pvmg2wz5qda", // xd-7myg.dev.certified.app
  "did:plc:e7zr3qvgggjppk36rc5ituud", // yk43ky.dev.certified.app
  "did:plc:3vhdsqke4o4gm257mvlejznp", // yp3lf3.dev.certified.app
  "did:plc:jcwaiilsegxuhauicfy4sq5f", // z0u786.dev.certified.app
  "did:plc:gilv4z32v2jbt2hfbiycfqlk", // z13ibc.dev.certified.app
  "did:plc:shhmjijqn74nj2w765ca3iws", // zp8v8f.dev.certified.app
  "did:plc:j5f2uzchuc2ytke4xgsj5xqs", // zpopk7.dev.certified.app
  "did:plc:x2phuarthgbipqenhp3hft3r", // ztd7yq.dev.certified.app
  "did:plc:753zsrokxamodrteyi4kz3pt", // acme-af.pds1.test.certified.app
  "did:plc:6yz5qtoo23zk5zzspwynfozr", // acme-aj.pds1.test.certified.app
  "did:plc:tkf6unmuubdd2sdsgx5ott5l", // amazon-sacred-qn86.pds1.test.certified.app
  "did:plc:uauohkbmtjhtf3d3ncmbuvnc", // badge-demo-org.pds1.test.certified.app
  "did:plc:z7mstadkybqmyvmsspztwnoy", // bb-dev-demo.pds1.test.certified.app
  "did:plc:kk3mjbcmq7y2mgq2gm67iqof", // best-group-ever.pds1.test.certified.app
  "did:plc:gzf4c7s6azj2bly6upiuqoq2", // brave-earth.pds1.test.certified.app
  "did:plc:ec3aoq3lp4o2f6szljfc72fk", // cabarete-sostenib.pds1.test.certified.app
  "did:plc:cdna2lbnukbvzflnpip6fvhu", // demo-org-1.pds1.test.certified.app
  "did:plc:hgepkboijmdhcr22terpch3o", // demo-org-2.pds1.test.certified.app
  "did:plc:4qtsferdumjiauupndyvzzzs", // demo-org.pds1.test.certified.app
  "did:plc:yjesj25qtfjsjq3rtypkiip5", // dripsorrrrr.pds1.test.certified.app
  "did:plc:75kbq5rna6payglpgbyhd4ic", // e2e-org-mn92p2rf.pds1.test.certified.app
  "did:plc:kuhiv4lcjq53s5pdz26raiyx", // e2e-org-mn92v74o.pds1.test.certified.app
  "did:plc:335fmxyucjpuarslnr5xyv6l", // e2e-org-mn92xyvi.pds1.test.certified.app
  "did:plc:wi4g3gipau6oxm4ugmvsa6lu", // e2e-org-mn9324w3.pds1.test.certified.app
  "did:plc:k7wzsluhexjpn22ghy7vyqiw", // e2e-org-mn935fg4.pds1.test.certified.app
  "did:plc:dadlgjibyqtpsodixpkpolmw", // e2e-org-mn93aqcp.pds1.test.certified.app
  "did:plc:c27k3mjxni6fzzk33lstlom3", // e2e-org-mn93khuo.pds1.test.certified.app
  "did:plc:nkwz2hnzoc6qd46rcjr7yxrt", // first-org.pds1.test.certified.app
  "did:plc:6qvtxgnoatwkcg762wj6plyb", // gavilana-permacult.pds1.test.certified.app
  "did:plc:bryfd2yii7nglcbrcfdcksyq", // green-acres-org.pds1.test.certified.app
  "did:plc:d6a6ojjrawhyhv7izsei4pew", // green-ideas-c-ided.pds1.test.certified.app
  "did:plc:hcnvjc4elz4q6jbp6cqz2ee7", // green-lisbon.pds1.test.certified.app
  "did:plc:vhm7qsjprpxfg5buwikyyrbe", // hc-foundation.pds1.test.certified.app
  "did:plc:3os6g6moxy55trofwbg6lg5s", // inanitah-6isd.pds1.test.certified.app
  "did:plc:kglsmdnb4s26tqfyc4twnz6o", // inanitah.pds1.test.certified.app
  "did:plc:zh34dkj4ucbrsnkoigklng7p", // limit-test.pds1.test.certified.app
  "did:plc:eaqleejyfwrozvr4pjqolx2y", // ma-earth-dev-tr8x.pds1.test.certified.app
  "did:plc:rf4i5u6cizjawiep53titvjq", // ma-earth-yf12.pds1.test.certified.app
  "did:plc:aylmoqf6t523ieu6qc6fmjd5", // ma-earth.pds1.test.certified.app
  "did:plc:sstfq2wzmqlzm6nouoisv7a4", // maearth-dev-1.pds1.test.certified.app
  "did:plc:yrjorjqsugahmkl45uzv5w2c", // maearth-dev-2.pds1.test.certified.app
  "did:plc:e3zm66zgicamgubvauadslal", // maearth-dev-3.pds1.test.certified.app
  "did:plc:xjgvs25nisqkzkq26jpze5zn", // maearth-dev-4.pds1.test.certified.app
  "did:plc:kajwojkvrhqa5gmwrs6nu7et", // magic-greens-inc.pds1.test.certified.app
  "did:plc:sznlxhzuap2dx6cs6rvaavwn", // mangaroa-farm-c7kt.pds1.test.certified.app
  "did:plc:rdm55mrwwu4bftd4x4vgovn7", // mangaroa-farms-1.pds1.test.certified.app
  "did:plc:qqm5qieg3tgcoh3uuuff52o4", // mangaroa-farms-2.pds1.test.certified.app
  "did:plc:25bffhj7nhsirqmlnjbessfb", // mangaroa-farms.pds1.test.certified.app
  "did:plc:qvlwb7qqbjkkod3drir2cngn", // my-first-org.pds1.test.certified.app
  "did:plc:7d24cbh6ideq7pf4ndycvbjq", // my-new-org.pds1.test.certified.app
  "did:plc:qgr64rt2thwhpzwcpatn2u7m", // mytest.pds1.test.certified.app
  "did:plc:smsk2rvsvaf3s7wkbcxfuqt5", // new-group.pds1.test.certified.app
  "did:plc:bxc46sy3q5dxgs7zmxzyfx62", // new-groups.pds1.test.certified.app
  "did:plc:wd3npx2x6cjowobw5zca7y5q", // new-org-1idi.pds1.test.certified.app
  "did:plc:26catt3h27vatlqkk3oncc6d", // org-1-3mul.pds1.test.certified.app
  "did:plc:zit4mxdxcmrj34rfnlprbj4e", // org-1-he4e.pds1.test.certified.app
  "did:plc:4ak6dxu5nah5vl6wb4kqyv7b", // org-1.pds1.test.certified.app
  "did:plc:jlgtlvmfoop737fffmo5hs2e", // org-demo-new-db.pds1.test.certified.app
  "did:plc:tmu5jy2rh7f6gyzi25apj5in", // org-fn0b.pds1.test.certified.app
  "did:plc:hal7yv5dptriy2zcg6rclt5n", // organic-technology.pds1.test.certified.app
  "did:plc:ei2quxybjl27utbsgro3dqno", // rancho-mastatal.pds1.test.certified.app
  "did:plc:hnkxqffqawwgv7knvji2lc62", // sahel-initiative.pds1.test.certified.app
  "did:plc:6cupjd36ltoyqli7ulxobfer", // stagi-mn91lhjw0a09.pds1.test.certified.app
  "did:plc:snubxjixdppih7hjxibsozvb", // stagi-mn923wo918a5.pds1.test.certified.app
  "did:plc:qhs5j77rwnoqltxvp6ow2xto", // staging-e2e-org-1.pds1.test.certified.app
  "did:plc:f4d3e7t2enzyxo7cndhj4csw", // staging-e2e-org-2.pds1.test.certified.app
  "did:plc:zxdfg5wlzgv32545cdoyz6gb", // staging-e2e-org-3.pds1.test.certified.app
  "did:plc:sofbaxdd72ey4wmzbygfgrby", // staging-e2e-org-4.pds1.test.certified.app
  "did:plc:ihtn24dr4v3ms3xgtyb6qrq7", // staging-e2e-org-5.pds1.test.certified.app
  "did:plc:yqft2kjy7uouimvpe6a72cbw", // staging-e2e-org-mn.pds1.test.certified.app
  "did:plc:2hcmduhfjc2abr4eg6wwjxgh", // sustainable-green.pds1.test.certified.app
  "did:plc:oojfoazg4x6fkukxd33g3mze", // taino-farm.pds1.test.certified.app
  "did:plc:pv5e2yatrvx5desfe24h5ulk", // test-group.pds1.test.certified.app
  "did:plc:4d5sjdiyqpkeltj5koc7bzfm", // test-org-create-12.pds1.test.certified.app
  "did:plc:toch2ryulgukkauwbxuwzqmb", // test-org.pds1.test.certified.app
  "did:plc:wznd6ewr3eu2dgq7hiv3e4ni", // tobytest-1.pds1.test.certified.app
  "did:plc:pibypag5pysti7sqr5gf6ysj", // tobytest.pds1.test.certified.app
  "did:plc:pnz6yjtrnwqvmk6m3plj6bm4", // tree-stewards-of-l.pds1.test.certified.app
  "did:plc:k23z5nlmx4abbgqwz22h4tiv", // verdant-hour-init.pds1.test.certified.app
  "did:plc:y3pzowxfciewatgduzwal55c", // wonder-greens-ltd.pds1.test.certified.app
  "did:plc:su2zbq45jlxv7mrj3aak5vov", // wondergreens-ftfh.pds1.test.certified.app
  "did:plc:ukuo5crk27vahz2odxfdyaru", // woop.pds1.test.certified.app
  "did:plc:3arrh24n5iki37jym2kwqdrm", // 1in4xf.epds1.test.certified.app
  "did:plc:crf5rbx5a5wlawewkfxh3syx", // 8k1n71.epds1.test.certified.app
  "did:plc:b2w2gxc53yoe3fvc4fu4pedr", // awlhcp.epds1.test.certified.app
  "did:plc:cqyd363i46d3o3z4kxb3xm3s", // bf4m97.epds1.test.certified.app
  "did:plc:rkni5nycfddq53hjspoolw3p", // holke.epds1.test.certified.app
  "did:plc:fjitforajocxssw732gzsf22", // kzoepsaa.epds1.test.certified.app
  "did:plc:zyz7h7voxlrdwdtblzwqsres", // ofz0ja.epds1.test.certified.app
  "did:plc:xisekhfy3kfqhr5c2dvloz5w", // thrustel.epds1.test.certified.app
  "did:plc:62sq3uarbyz3bwbpuuin6olm", // toki.epds1.test.certified.app
  "did:plc:cqdsge7nhwx3jt77qdyq75jr", // kzoeps.pds-eu-west4.test.certified.app
  "did:plc:ooawx72l2ql6o7luyddeadsc", // maearth-lukas.pds-eu-west4.test.certified.app

  // Accounts on production servers named as test, QA, E2E or staging
  // accounts, by handle and name.
  "did:plc:q2bwapl2cwqe3i2ld7d7b6b6", // adam-group-test1.certified.one: "Adam's test group"
  "did:plc:74cfoejwlgkh6yrkj4mrnje7", // mt0201.climateai.org: "Alpha Email QA Org 1820"
  "did:plc:wrwxdso34dkacod7qpxtlctq", // ktzn58.climateai.org: "Alpha Email QA Org 1826"
  "did:plc:p2s2c4eiz2phdipf74ymlenp", // 1n9jor.climateai.org: "Alpha Email QA Org 1828"
  "did:plc:5tbxacqxide5oqlidtxsjl42", // audacious-qa-test.certified.one: "Audacious QA Test"
  "did:plc:mc23ja57aypeoxmfoxflat6d", // n5ae55.certified.one: "Cee Gee Ess Test Bud"
  "did:plc:fs3esdb5n4zh7zgvtb6otb7s", // diegorb.climateai.org: "Diego's test account"
  "did:plc:zylntoj5znwktipwyxyb5dun", // email-cleanup-smok.certified.one: "Email Cleanup Smoke mqo45ll1"
  "did:plc:jcx6aymoibefhedbthkassmf", // email-cleanup-jltn.certified.one: "Email Cleanup Smoke mqo4s1ay"
  "did:plc:rb3owyfdkykxapha36urzj3r", // oloh5b.certified.one: "Erika test"
  "did:plc:4g3g44u462pwrjedyq4i2lmp", // 1vi9an.certified.one: "Erika Test Donor"
  "did:plc:qsquywqlj34u4t4woylxjj6a", // ssk9zv.certified.one: "Erika Test Host Partner"
  "did:plc:z6ske4exximxkkbuat6oosr6", // 1l95lb.certified.one: "Erika Test Saved Cards"
  "did:plc:zagsuqwe2rv3bcnlskh5typ4", // 1eau43.certified.one: "Erika User Test"
  "did:plc:amhpp6y4vb7dpcoo55qk6tzy", // 16btm3.certified.one: "Hans Test"
  "did:plc:2pvolgby4upi6pcwziusciv3", // 1ptx4p.certified.one: "Hans Test"
  "did:plc:mxcwrjypv5k7cal74nqt7426", // nkn3tw.certified.one: "Hasoc Test"
  "did:plc:czr6mbgp37fsyerrflbbxlue", // dj44rp.certified.one: "Holke Brammer (host partner test account)"
  "did:plc:ohie2quwlwgrlvxt6som2nfx", // test-ownership.certified.one: "Hypercerts Foundation"
  "did:plc:xjdomyjwsfoxriksvdodq4v2", // hypercerts-test-or.certified.one: "Hypercerts Test Org"
  "did:plc:r2muuyqgphyrevusqav3zswg", // 1c2nmo.certified.one: "Just a Tester"
  "did:plc:gsyysjfmrbekrigx6cmzzxq5", // 1ru7t2.certified.one: "Just a tester"
  "did:plc:bqkfguw3v76x5arrun2vybp2", // 1ev03w.certified.one: "karma test acc"
  "did:plc:zvdj7ksh64k6ag3ck57ce5br", // 101lkz.certified.one: "Karma Test Account"
  "did:plc:omza3ygywwn6eumu3hr77guw", // 4wyeh0.certified.one: "Karma Test Account"
  "did:plc:cv3lslui5dn6cbj6uyt5ahes", // test-a73466.climateai.org: "Karmas SmokeTest @GainForest"
  "did:plc:gb5nwemtsnje3hcpaioxbwvx", // karmas-test-org-fo.certified.one: "Karmas Test Org For Emails"
  "did:plc:mtxfcs66xncsvyxeolrz7p5m", // kristofer-test.certified.one: "Kristofer test account"
  "did:plc:rw24vekohj2be2wkercdiv5i", // 1ik6u5.certified.one: "Lucky Tester"
  "did:plc:tu3txnhvd2lz65mmvocmwikn", // 1kwy22.certified.one: "Lucky Tester"
  "did:plc:54g7we653hjojfdvtx3o72dd", // 9mhgzl.certified.one: "Lucky Tester"
  "did:plc:dh44olmnwy6c7m4qu4drdk66", // 1jlo51.certified.one: "Lukas QA Tester"
  "did:plc:z5bak7mlknbd2ts2w2pmsx5m", // cyxg5f.certified.one: "Lukas QA Tester"
  "did:plc:cshikhkxwhmxgwxqfdlcrdir", // ma-admin-stag-pdbd.certified.one: "Ma Admin Staging"
  "did:plc:koyksfkcpzje2gpft56huwtm", // ma-earth-stag-gf8h.certified.one: "Ma Earth Staging"
  "did:plc:rhj46xcmgiaolao3ictxtqz6", // ma-earth-test-org.certified.one: "Ma Earth Test Org"
  "did:plc:altagnx5uu47gskadx66tth2", // ma-earth-tutorial.certified.one: "Ma Earth Tutorial Demo (test)"
  "did:plc:luetreypzfzbnb2owkw3zuhi", // hygpoh.certified.one: "Matthew Tester"
  "did:plc:2a237ufmwzusbpshbe2z4uqx", // 3kpya1.certified.one: "QA D3 Deletion"
  "did:plc:vjqxyn2hi7hdvdhiookxkwx5", // 1k2tlv.certified.one: "QA donor v0.1.759"
  "did:plc:p2jrlrpvvmsukrqme6vonwu7", // 1iinov.certified.one: "QA Guest Chosen"
  "did:plc:cl3c4norazcrn5wa7cn52f2f", // 1sw8ww.certified.one: "QA Guest MA-10721"
  "did:plc:hsit4zjpdeyzlwae2dlw7ybs", // qa-scope-test-org.certified.one: "QA Scope Test Org (delete me)"
  "did:plc:2xottfvnbtsg7nullvtoiuro", // qa-test-cooperativ.certified.one: "QA Test Cooperativa Ladera Verde"
  "did:plc:xxvl3ejyj5dxx3datqahlwzl", // 1g244t.certified.one: "QA Test Donor"
  "did:plc:ptld3welvepxon6mpaqmelbp", // qa-test-evidence-2.climateai.org: "QA Test Evidence Org R1"
  "did:plc:ultz53nit6tpa27pgrlqzawk", // d2mp63.certified.one: "QA Test Follower"
  "did:plc:73rne5pkzu7mmfbf5zmykuy3", // 1bdg6z.certified.one: "QA Test Moderator"
  "did:plc:do3mdawornjeo7bsmzlkmz3i", // e5w6ul.certified.one: "QA Test Newcomer"
  "did:plc:tsnat4m64kzjdbfu4vghpo5w", // qa-test-org.certified.one: "QA Test Org"
  "did:plc:x7ywghejln5z6nmi4sja7ys6", // a57wei.certified.one: "QA Test Org Admin"
  "did:plc:lfah3l3uecqgtohk4zpmpb2v", // qa-test-org-draft.certified.one: "QA Test Org Draft Dec 9"
  "did:plc:4yjepeh2zhb7yrakou52m45l", // qa-test-org-v0-1-7.certified.one: "QA test org v0.1.720"
  "did:plc:2pc54td324bjphrgqv3shqh6", // 11td6i.certified.one: "QA Test Owner"
  "did:plc:ystavapeuyjdrnjda6baymgf", // mfkxel.certified.one: "QA Test Poster"
  "did:plc:7xn3taepr3bqnvd7rsfrlblk", // xlx8a0.certified.one: "QA Test Private"
  "did:plc:2zy7qdzpd4eo4l7mrgdtblgx", // 16ilqo.certified.one: "QA Test Steward ES"
  "did:plc:rrgqjogdsvfzqzu5spw7qvsh", // svc-agent.bsky.social: "QA Tester"
  "did:plc:5rj3sp6wzsvzycfbsya4cgtx", // qa-eco588-r1.climateai.org: "QA Tree Boundary Org R1"
  "did:plc:jcebre34czqzsscg3taualgk", // satyam-test-004.climateai.org: "Satyam Test 004"
  "did:plc:vkjj4ix67bwby2w5mrw5dvwt", // 3he4yd.certified.one: "Staging Tester"
  "did:plc:xi7g5vr5zld3ztxml7ywi4an", // usq6tb.certified.one: "Staging Tester"
  "did:plc:lyslxfsm72fsvhx3ej3yzyoo", // svc-agent-test001.certified.one: "svc agent test 001"
  "did:plc:dhiyra7o63anvq5szo6pt4ps", // o5lqdy.certified.one: "Tairone-Test"
  "did:plc:jo3if444g4o7vbt2czsvumjc", // bznnww.certified.one: "Test"
  "did:plc:6272xop3p5piez77eq2kg5xq", // test-gq5r.certified.one: "test"
  "did:plc:zemckqkijdyay66suvjpuqn4", // test002.certified.one: "test"
  "did:plc:ohjpdd2hfoc45rhsvydmzjf4", // 1g3hbx.certified.one: "test account"
  "did:plc:jeqsk4qzjpwtx6e2bvc6wpxh", // test-account.certified.one: "test account for"
  "did:plc:b7bgjfscgfurhxz5r2vybenj", // test-031371.climateai.org: "Test Certified Account"
  "did:plc:3eq7eujot6hsrlnil2ykbmz4", // test-03c392.climateai.org: "Test Certified Account"
  "did:plc:6olj6aizc3jd75rxy3hb4dh2", // test-21aece.climateai.org: "Test Certified Account"
  "did:plc:uimknfq3q4zv75t6h4bj7qbx", // test-85ff3f.climateai.org: "Test Certified Account"
  "did:plc:wilh5746w7xescm3ajxt4cxe", // test-a82424.climateai.org: "Test Certified Account"
  "did:plc:nkupwxg5e5rnrvsyi3rcvyim", // test-b27aa1.gainforest.id: "Test Certified Account"
  "did:plc:o62epp6lvlkwv3gim2iax5cl", // test-b42ce2.climateai.org: "Test Certified Account"
  "did:plc:5ite5nunf4zty5rbkz7r5tc4", // test-d0ca85.climateai.org: "Test Certified Account"
  "did:plc:qhn4bdfelnqzl7lr4uhawabb", // test-dcc70a.climateai.org: "Test Certified Account"
  "did:plc:jgwj7f3sj7xns6hciznsrlvo", // test123.climateai.org: "Test Certified Account"
  "did:plc:ovguahmhbsdfsfo6kw4rdvaq", // lpdduf.certified.one: "Test Donor"
  "did:plc:qmeztlby7w3q3ejilzepzrqw", // 1wj3ez.certified.one: "Test Host"
  "did:plc:dogdo6kk7asnyvfx6pwfsugm", // test-org.certified.one: "Test Org"
  "did:plc:smhstsed4sk5tziljpcbwuyq", // test0rg401.certified.one: "test org"
  "did:plc:kp5e4knmlllnw7yyr47ysibi", // test-organiza-uv4o.certified.one: "test organization"
  "did:plc:ouky4gvbcz356rnxnuz6ca6s", // test-organization.certified.one: "Test Organization"
  "did:plc:fcpij4vay7is3hcoyoc37ro4", // testorgtestorg.certified.one: "Test OrgTest Org"
  "did:plc:a53b7vjhpwyrtqbrlwhvcjle", // testrepo1.goodmkt.id: "Test Repo 2"
  "did:plc:p2ayikqogdxkbbd7bnjgj2fh", // testrepo3.goodmkt.id: "Test Repo 3 - edited"
  "did:plc:l2umqlzghfecmx7xca3qt3jz", // test-ec3489.climateai.org: "Test Updated Display Name"
  "did:plc:3g7r2bj56bmyukiq6gec6wxu", // 1rl60b.certified.one: "Test User"
  "did:plc:a2nov3b3n5ff7e4c7ckw5ssf", // jy9utv.climateai.org: "Test User"
  "did:plc:famgq4jv4qs3npkt3xjwal3f", // test-org2.certified.one: "Test-org2"
  "did:plc:ikyca32v2otdspvdovwhki55", // satyam-test.climateai.org: "Testing Org"
  "did:plc:2gizqcrsks6rmoswlhafpof3", // tkh3e4.certified.one: "testy test"
  "did:plc:6z3acvm25rzsrfexoqfxzwhk", // testy-twos.certified.one: "Testy Twos"
]);

/** Whether `did` is a test account (TEST_ACCOUNTS). */
export function isTestAccount(did: Did): boolean {
  return TEST_ACCOUNTS.has(did);
}
