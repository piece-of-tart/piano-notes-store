//go:build !integration

package media

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"testing"
)

// Printed page starts were matched to the unfolded MIDI, including first
// and second endings. A replacement engraving requires checking both again.
func TestClassicalTurns(t *testing.T) {
	t.Parallel()
	checked := map[int]struct {
		pages     int
		velocity  int         // zero keeps the source dynamics
		attacks   map[int]int // attack count by playback channel
		pdf, midi string
	}{
		19:  {2, 127, map[int]int{0: 191, 1: 148}, "55f7c9e3c63f3006f50f44eccdfb7b4f74b70cd9c606a62d377138450994a782", "6e0045d5783ff28dedcf05813074fe407ca3846e5e2a7246f2793ac5614e4851"},
		120: {4, 0, map[int]int{0: 1460, 1: 1023}, "7623bbcc69608c5e3dee9719bd81890ae8dd55088a6f51a25bd8234646bd6706", "a8ff24b340900baaa53e43ad575bc1857721706f0bd420425446f8b14e252420"},
		121: {16, 127, map[int]int{1: 3629, 2: 3621}, "f01f2da924c8a3242f785bfd0c1529b04032fbee38fc7960de6ed7fab3bff407", "cba2978986da83870f6d4a84406a9ed923adebf865f19931d629fde204c388d8"},
		122: {4, 127, map[int]int{0: 904, 1: 904}, "444ac71285ba0d38bdeb84e60eb01d08c9f971d629ba2b7f25a7769e632d2243", "5e6ac4bfa8fd44daf75dc09bc5097f97e0afd8e913a0aa7644b064644f4f61ce"},
		149: {2, 90, map[int]int{0: 330, 1: 287}, "6a522327387af9228bf695a806ecef4a2a018813135696ed90c1e2ebfe86a3e3", "af5a13a038863a2c323e11bcb6c42377187c0d4382de1cdf42be19129a328f4b"},
		153: {2, 90, map[int]int{0: 472, 1: 291}, "aecc1e7a39df2e10e769c4bc466e24ef100ad7208d1a1bb3fde15c988f158ef7", "e38616db5c600b23a8968b0e4c94c11a90bbc10e9e2a67d0af4aabdcf6807c44"},
		155: {2, 90, map[int]int{0: 547, 1: 347}, "56921cddbc1d07d1464bb218aa14d3851dde77faea5754ed7f858854815e33a6", "f1b90f1d6bebacf7efea14b67aed06759d72f016d42a7a69825fd19c8760d4cf"},
		159: {2, 90, map[int]int{0: 327, 1: 194}, "6af0f7d278282785a575869c87d37ee987fa50db36e9121c399bb4d89409a482", "37ecbf68509bf6d847ec25cd6f39fc9a5c0941cf99b67a5b3fa846b7a2e7fe3c"},
		160: {2, 90, map[int]int{0: 239, 1: 154}, "bb78d07ded06a061c8412deecb5ca35d84d4264ce87fe81c6444f66b21b3e0c0", "09d3ec7aee2059580ada07aefa32738ac06cf88e7272048c2bb0868f2a70a608"},
		163: {3, 127, map[int]int{1: 328, 2: 306}, "01e32e691172c3c22bca44f87127fcff60af41339d2a7380e812b70f73f3c021", "b61e1e4d4a42ca70efd0eb8a65de3ed0ca0ee9c31556354608f6caa360e78e98"},
		164: {2, 127, map[int]int{1: 247, 2: 248}, "c5d22101ccb251805124a3544ac3eebf30b9b7f24e4c387a53e7c2f128d1a0b3", "602579a39b5b0e13ab4740dcff36342302553dcbd3619066e678f0074890c268"},
		165: {2, 127, map[int]int{1: 243, 2: 200}, "5e71399f764ffdca2e7df28ffea92ad092221077eb1369e63d2208e7150e668e", "5ecc06eb04d56ea40bd4db64bfd49ac9bff523e46d134912fa5bd07aea1db1c7"},
		166: {3, 127, map[int]int{1: 352, 2: 382}, "a80b2cbb72f7bc624b0f20a184b741dcc35b71ffcacf117c4800968351b519f1", "8085d87bd49012a20afd59f79fd8a9864c4634b6303a7606e2e7a61b9e007542"},
		167: {2, 127, map[int]int{1: 242, 2: 231}, "b3002203624ab4a69976cbfa8ccfc7925c3f9a957a17a5a60e5fdc80cec2d582", "ee5e02d6a43cd9a45f6c10e3c6b3905190ed42521b1de7487fee8a98c3735eb6"},
		168: {2, 127, map[int]int{1: 297, 2: 301}, "9a0dd599cdea0e39ff8bff9192173a758c979034d3f7da777f4a099ee644b6ce", "07238719180171f76283756405ee43a0319226e869283bf29affb9e4c360e6f8"},
		169: {2, 127, map[int]int{1: 226, 2: 213}, "350b3f29d284b9a6c4aa08b84a86d65896ce10efb2e13563c7385e622d386f12", "64eed7d404ddbf668bef6a7e1d227390081e13731b9f2bf6c07792d6562eb822"},
		170: {2, 127, map[int]int{1: 288, 2: 280}, "c17bcc0aed2d4d0d3bdc4302c4bbc48757370ae3a21fb66de7e3a3b0f19585d2", "9f6fce0e5c6f4e8eb28c7decf45e1f1de4474771619bf22884bac12646c49a5e"},
		171: {2, 127, map[int]int{1: 301, 2: 263}, "d263a0db7f29e0a4c95110d53c54ba1a25a77f39e13a56b91cb998598cebf571", "e5b4dd4790ee2f2fdadca75630790a373363e1f6cb4558838e34bbad907364f1"},
		172: {3, 127, map[int]int{1: 295, 2: 297}, "159211c9fe3858d6adc0996fb6c0a567ec15c27f01ecfd34041486d4af156ad7", "8ef3606dc2b71c51c7c0e4438080ed641963e1a8e69d7b82aba42a04ebc5e9b9"},
		173: {2, 127, map[int]int{1: 262, 2: 215}, "3fdf7b44076b3306f41154da2f0920f15eb167c9379c617190bb9960d94fe1c4", "4b629b29d815d9f253600836a2801444780f20718b74892c502a044da6f85a88"},
		175: {2, 127, map[int]int{1: 272, 2: 142}, "9cc5f1c500605dd84bb1ea6a66aeafd069c832c6aa60ec3be6e0f87ca08e59d5", "f054a135b9ca9925938c5c46606e56b8adeffcd88b60094995c7823304435b15"},
		176: {2, 90, map[int]int{0: 406, 1: 247}, "c5539149c91d68669e834aa26028ea5bce32cc3b7b3eb625a990ad9560c636a1", "f83c5ee49e0c38c0307fffd2294e39f8f38b63325466383706cd886592ea8ce3"},
		179: {3, 90, map[int]int{0: 646, 1: 829}, "087b318c4f5c026191f67271b6bd18541dcb2e6a22f2a2f2799b2a3eb123fe2e", "2f1eb6005ff4d15b39791df25612c574b02c9dd40865781c8919cd946f3e1e24"},
		180: {3, 90, map[int]int{0: 749, 1: 462}, "966247d3ef29b612d6a964d86cbad1d66926faa8dd9f9c87aaf53cc3499ab9cb", "b3f34ef3d12dac32d9fa549680b2f6625641f744fc2559945907fdd7935caeac"},
		181: {4, 90, map[int]int{0: 1017, 1: 673}, "d824ecfdd9bcfe118f6f34b2dcc5258a8a8b4a1ad1b2c7250bf174d8001a158c", "f6c6c558f669e80318ff39faf8061825e2ea3b346d2a32be74d5d2de00427e99"},
		182: {3, 90, map[int]int{0: 657, 1: 461}, "20b0936f22a099f262956ca34d5b92b3e9ab4f3fb5fcf89ece57977c6de57247", "b34a5c54a5dbc467656b2f03af29efefb735fc6b1bc3f6147723edea1505049b"},
		183: {2, 0, map[int]int{0: 666, 1: 403}, "6033bb3864cf2a965a970df678d80fab2f0c8e87a732054524c0353299ce7a7c", "d105169497a3bf92ee134c65c78eef1e5e7192fa53f2e9fedd4115681fa5a692"},
		184: {4, 0, map[int]int{0: 978, 1: 769}, "d2abed07bc7a269f4230624e285fe1954cf06d0bdc060c9f360a9a2ca4f1de8a", "7d93b5766f58d7e2f526135d6504eb65bfd1f9922dcf2dd020a01d6022f7329f"},
		185: {8, 0, map[int]int{0: 1045, 1: 1115}, "7ec91e85df16ded206b1ef4d8e7b1f2a4c1e4ef71aeab862b46c337d729a9ed0", "2361be7e5ad570164438b972f81a818ae80f5d3d0422ca5fe9f82682ab9b896e"},
		186: {8, 0, map[int]int{0: 1062, 1: 1106}, "a99f21e735b95a222fa4455edcfbb9428485385d97d782fef9373c0e89c897d6", "8854cb50a05e37043c3c7256c0b196f29cd8d3b3ac78a8ed636e749aa1f8e1bb"},
		187: {7, 127, map[int]int{1: 1109, 2: 966}, "250feb82dc4965569c1a8bb6a64e2201abb84a668457a984bbb817c9dc5333d7", "59e09a0eaa1c049b871f4cec47ea945dacc3d0a038217abfc36fa02e9ac693df"},
		188: {5, 127, map[int]int{1: 543, 2: 725}, "b80821ca17ae94f4548a29013f8a5263079bb29af26f294a227a67fd3b1cc060", "c6b7daa1f65cdf62b1a78eb60c2c0484a4ddc22a3216553b70cffc8ab2aac5fb"},
		189: {22, 127, map[int]int{1: 261, 2: 3448, 3: 713, 4: 1845}, "128a4333e8ed8952919fde56e139812ed1c67a99abdf7e38d29a5e131aa11fb1", "81a793066aca5732fadcca654ac6d92f0037cdf531102016d87e2a8e7a462afa"},
		190: {6, 127, map[int]int{1: 1703, 2: 1031}, "fa348013740258da2b57bbbf7dc00ec70a69849bc62723afaf71bff6e6eea03b", "e4d05090dcc84046317f175fc75c85c59f3327f1966e163b0750dfa766fd49e9"},
		191: {10, 127, map[int]int{1: 3243, 2: 3137}, "f1e33fdceea69a282920f310c00080f687b25ef99432b477ab2828aa357d86cd", "112b07b84dcf1396e2f9cc50e03b6371dff68e76aa22da235e8875f6ce1ad3a4"},
		192: {14, 127, map[int]int{1: 2654, 3: 1824}, "94986e3b9b297c7cc6ae65fbe6eef9fca4c966dab5dd50b6917ece0de54ab588", "4f61e34b78fb2d3e0f91830769b914147c71aee379466ccaad4dd7228925177a"},
		193: {2, 0, map[int]int{0: 329, 1: 250}, "9ae8790fe5b298a643c661663e2060805e9603de9a34977c77e367a7a51f7d37", "87bd494877ca42f4c3f046d62fad148ce85270cafe0069b62a2380b78c63b6a1"},
		194: {2, 0, map[int]int{0: 223, 1: 240}, "78edd8de7ab555627d4ed11352b03dec349f5c1c88f2d69324a407d8686bf863", "bc112ad07760fc1e42fd33ac837ea34cd7a7bf47c3ac7521d8da132f7b102f65"},
		195: {2, 0, map[int]int{0: 262, 1: 234}, "483713f701fba341c1f0df4ba8e8ff4576bd69ce5d74d961a0a21d1ca7a6e7ef", "8e30e2598893fbfcd84d775ec7c40d09438a6ed29d03857bfb29a1b17ca2f36a"},
		196: {2, 0, map[int]int{0: 212, 1: 175}, "4b3e046038ae7969d0e645058cddc54604b6c7876a3dfb039c5d6efa2dbaba27", "dfb16b4e376c545e816306e38c0acbf92dc5a5d769d2f2ea2de9b14aebedd9d8"},
		197: {2, 0, map[int]int{0: 255, 1: 241}, "5bc3d19bd9d6f4b697d21d8824216f428615993b94298f9e7af72bcfbeb5db74", "a08ab8554d83e54476b1000a8ec2d977835c9f207c3016e7d955cd37dad55a62"},
		198: {3, 0, map[int]int{0: 257, 1: 343}, "c5480b4c999d05bd76605425d6af67193efc2906121b77e1865fbffebe3534a3", "a9fe82814a7684bed177d5ad54ee3b29f11328e8b4452a46d7726d20c8d510dd"},
		199: {4, 0, map[int]int{0: 439, 1: 788}, "81d6b088cc3b136e9589ff10e2500b19342f0db49a73e380b56c125a1478073a", "dbb7ffac4c7299bad98d445932f63464f647d89eef0b67853a671e92f337d814"},
		200: {4, 127, map[int]int{0: 812, 1: 391}, "33b4052670ee2b7a3b55605aad23a1dc0b9c9cb5da4f3bfd721f00e70c508391", "5f48d26f027abf905958571865de36ea3e86a513ed6953b76a24f2af5397e041"},
		201: {11, 127, map[int]int{1: 1247, 2: 1305}, "1e64c8327d654ea39856d01a982625e0f3140467c3a2c299098aaf0796af99f8", "7d89d43a5eba9773ab49287874806084622830f7588598bf42641ad557b6d276"},
		202: {5, 127, map[int]int{1: 696, 2: 537}, "8b6cac5b5827009b29e7c5ef3725a79e3d24eca6b05bb2a0e99cba6a703efc5d", "b70d9b70b901c2272b4c3a941853dbe1df36f63189ce14893f678ccb8dd855b7"},
		203: {6, 127, map[int]int{1: 1113, 2: 802}, "beda5c3388b3c19523f2d5628deaf12c26d34c5f04b40ab8b3de349021be9202", "72ebb89ede5671dfd6700d27fd565ec7954d82e973144524acf3403b9aaa6dff"},
		204: {7, 127, map[int]int{1: 1178, 2: 958}, "fed1bf40ea28dc89813fb17372f63c4cfa20c830b753f6427bab0aafb81404ff", "0aff5d53da937a86a54358706aae8e512f381ba64d0718d5743216d073d399e0"},
		205: {9, 127, map[int]int{1: 1079, 2: 733}, "9f59840d968c3da896d2c1fffcf58171251490cc097e5f8f9f6fe5659a155921", "28123ebdf880d747f21ed41cfd8f679f8e8bcee89a7f08e0e519972d1226e4c9"},
		206: {9, 127, map[int]int{1: 1302, 2: 1327}, "df8edde514cf0dc7c7010a797709fc53ac06f4f8ed159d9aabfeca02c5200f2c", "1cbb47cc075054c97408c2e119cb6070273fe1e0c778e2abd29aecf98f79eb1e"},
		207: {12, 0, map[int]int{0: 1853, 1: 2161}, "42e52c97f93eb62f93e6935df32bd310e368f1f877a6dfe75c161442c51cb8be", "399ff2db1e72a7d2e10c6b4157c8ff34f4f5adbac6fef992f0f695ae248c7634"},
		208: {2, 127, map[int]int{0: 785, 1: 602}, "5f8eb0da9ba26933765e7920a41be84c1ba439fa60f776f5c95815cb4713e15c", "74a3ba7798c99340a88844d7deabbe35369a75e09771cc234bae6986d3e46a1f"},
		209: {3, 127, map[int]int{1: 403, 2: 311}, "dfbf7b94488cd7ab342ac256604fcad4ac4eeeb584c50215836d70191685bfe7", "81123c5d14cf383387b90e7e4aaf6f17ce7179a0a60831be69255bcfe30b3d4e"},
		210: {2, 127, map[int]int{1: 432, 2: 248}, "8b6f9657529bc4a9179acfdb61dcd7bde221ea58ce3e5b99155fa80f8987bb10", "e8b14d27fa423d9e60f1e88ad07a5200fa91e8a39531f18282a0e26b2d3165d8"},
		211: {3, 127, map[int]int{0: 841, 1: 537}, "6246b13538fd954b0e0b59511d3e57333aa2d658fb78c3aa65171c890c897fb1", "e9fc0a4895d6215d647accb83299c6c89d900073e594566d7451c274cc58cb8d"},
		212: {2, 127, map[int]int{0: 508, 1: 635}, "f24becdf6e666c8d692eddbb4150b4a68e9fe8913ce893afbf7c929b77fdb8eb", "f8c5b689e57bc4a93fa0ee66c4d152335d4218eb3529dad2c63c0581864d963e"},
		213: {2, 127, map[int]int{0: 420, 1: 391}, "45708db6797cd5597e0a45e4858c0abbaedde481ea11371de6c64d7db726fdff", "6e891f8896716fa16c9262027cbff34bdfacbf3c728d70d88a4829091a7a9ee4"},
		214: {2, 127, map[int]int{1: 320, 2: 252}, "a7e7d6c1a0800da7e3e2feea2bbb968b6191eca1fb87f0a792373d74d87bdde5", "841f6f64113cadd8ca3262671abde5aa6f09e20b243e059d2298d8184338c8d4"},
		215: {2, 127, map[int]int{1: 411, 2: 257}, "0606e0baa6b0a645dbb05d5fe5d5e562251c872931111db8cecd855aa43a3f5f", "4fd74d7a22ecef9c3e28e617765669a4450b85f8c7f14fb274a780ab98daee06"},
		216: {2, 127, map[int]int{0: 332, 1: 202}, "87c835305a8592efd9c346be223c42c1e34af955a0f972ccf276f4c2fea27f01", "bbbd022695757c1adfb73c12b2b2e12c1478d45ac437ee59330a9cc7d9c1a86a"},
		217: {3, 90, map[int]int{0: 399, 1: 348}, "9f73ce5ee9924a122e38261db6f3eb395212181dabd499e0e82bf615f636141e", "d73c189393aacda2cf439d246db7aa0fea9408087a1e5fdd27ed9225d72010bf"},
		218: {3, 127, map[int]int{1: 348, 2: 312}, "b39eff4d576bd6e72de63f880ca0f7372962c5864424fff8976e0f660696c3fa", "e712c3e9043c2f29d943f837a1f3895ee425117062413ece4811c7b432125647"},
		219: {2, 90, map[int]int{0: 444, 1: 440}, "7c6d55c51301af0c78a812e44947b9c5a8887947354c7d0d8ea64d630ade3e46", "fd036fe8de013bd3899b0efef77677f4e079e737d4697844432f12acf2e6d7b7"},
		220: {6, 127, map[int]int{1: 792, 2: 883}, "c27b92fce9408c552df05e7cdd6bbcd925ce05350d91b43c36442ad171684df4", "db70c788926524fb75fec6586903ae07e23166c11ac55e0106d97ba80675f75a"},
		221: {3, 127, map[int]int{1: 329, 2: 294}, "5deb93ca95a57fe94c092bcdd7cf6716384836b63aae620a7b835be04ae3ca80", "ecb927974554efdf3e5ae4446ca5145c65f8c0a9f123cfeb2ffe9bbabf43c140"},
		222: {10, 127, map[int]int{1: 1416, 2: 1710}, "75efa37ceb53f69a99e4fa615274a3d9424aa77ccc3b15b0b324554717c68c1f", "0657fbc873711d6a22761be2fc19df3fe338f61cbd37806a4314017badb5bf07"},
		223: {7, 127, map[int]int{0: 1021, 1: 1033}, "317466467328041a2154976f86f19fce644af086bc659296ae45981451eaa823", "cabc8de6a267d8dc16bd9baed7d924c58c637b0147196a3d252a925fc6e5dcf9"},
		224: {5, 127, map[int]int{0: 1062, 1: 912}, "7f8b4282bf1e739410dc6724d4464854fa72b928339944d374cb531b7b600e3b", "aeb55b48e5f61de1faeabd07981a67c54c15b9f257de5b20ef202578860edd91"},
		225: {10, 127, map[int]int{1: 1509, 2: 1355}, "b90704bd455c511f490eaa1aac042f75d9a45fa3462602cabed98a3f934468aa", "9b307607864c5b8d43f053b000721b4e57a047a045d9f149c70d3c2eab382f16"},
		226: {7, 0, map[int]int{0: 863, 1: 763}, "2e0b1c27a2c18e820016a3e6388a509240e0eb95b2a31af30f20f1b3a891ec0d", "982ac76bc29e25a5db2b605dbf4e859bc5a69d09b012ac6f3491748ce7e216bf"},
		227: {14, 127, map[int]int{1: 2690, 2: 2645}, "155d376e0b2c55e8e7ba54f7413ed35cfd64f9a20b6fedad43abf5200735a7ee", "f3fad393cbb0ff5221abf2634fdc0f8e97c2bcdb3bd33713ee8556779ca55a17"},
		228: {3, 127, map[int]int{1: 529, 2: 353}, "181ed719fbd2ccae56d743b7b91c2c87405d16b6081bc4eed1570f13447b0ace", "8e12366d3faaf102e15fe5b269645650c73bdcacf3cee8fa07ca0a94729473c8"},
		229: {9, 127, map[int]int{1: 1719, 2: 1458}, "9d64a6c821a06b76e57a227dbd3311eddc568b8804c63fce44f9206bbc07e2f2", "f3b74255597d047270222f5bdc9ad46a6c2709a1af3bd7f81313669a83d3ab71"},
		230: {11, 127, map[int]int{1: 1761, 2: 1454}, "19cce619e9b9234e687a59043b89bca6ce50f99bf62208d9f25085179fb7dbb0", "1742056fc3573f479cb522a06588056fc10000f0ad052073c57486b2cd288968"},
		231: {3, 90, map[int]int{0: 639, 1: 450}, "39e5d487057e74752a10a43db706b9c42001bacd76ddcb0beae9937afffb114e", "5e12fd9dd276177106c3f7180be84acf1e14967c4af2550436c5b7c1469ed207"},
		232: {2, 90, map[int]int{0: 392, 1: 406}, "781be7043c844282f2fc53f60f49f214343ba27ba83f34773c1380e5485a44f7", "2f24654d937178f9fe42a0cd6833e23c99313df7c6a1e91723a074330ab07835"},
		233: {3, 90, map[int]int{0: 989, 1: 733}, "6cb2dd5ae59ed0458c6b6dac5d3063670939b3edd9586b92eb8b30829aea1c91", "065d4729bb9467a86cf72d8e109822bf881952cadb1a4a2d7b0c06371b76c49a"},
		234: {3, 90, map[int]int{0: 685, 1: 453}, "bba79647f43f981f2625b7759e81c5e06bba42932aabeb0a53b2b7e509b55448", "8a1260eb8196f987fc340a203c7694d6bce1e6957ec5ae45ab9551df63f88d59"},
		235: {2, 90, map[int]int{0: 278, 1: 174}, "fcb04795e08072c1ac63daea1041b980af7be571e618cbf9b59e9bb826233e22", "c4ac9774b8215f8ef193230d61c86de7e39ab747ec86620a07a33e3ad63e2be1"},
		236: {6, 127, map[int]int{1: 1015, 2: 565}, "0fda613c5c6c933ebcfcf7da702919ff2f079d5d150f322ad186cb7a1f6c8e97", "2064d38e3695316036ac256692eec8cbb50a8aa825ebf57254831a980a3e140a"},
		237: {4, 90, map[int]int{0: 580, 1: 441}, "1abb54fdd4f0e6361573ce8a589331e2e8fbdfe00e8962d6ac69e70d7fe54f13", "11ac88d38c2977212cd7dc29efec85f29c575aa1b736a9122aae27fc513f8d7d"},
	}
	data, err := readGuideFixture("classicalTurns")
	if err != nil {
		t.Fatal(err)
	}
	var tables []struct {
		Number int
		Turns  [][2]int
	}
	if err := json.Unmarshal(data, &tables); err != nil {
		t.Fatal(err)
	}
	pieces := Classics(t)
	for _, table := range tables {
		n := table.Number
		want, ok := checked[n]
		if !ok {
			t.Fatalf("unverified or duplicate timing for %d", n)
		}
		delete(checked, n)
		i := slices.IndexFunc(pieces, func(d Demo) bool { return d.Number == n })
		if i < 0 {
			t.Fatalf("no edition %d", n)
		}
		d := pieces[i]
		if fmt.Sprintf("%x", sha256.Sum256(d.PDF)) != want.pdf || fmt.Sprintf("%x", sha256.Sum256(d.MIDI)) != want.midi {
			t.Fatalf("%d: check printed repeats, page turns and performance against the new edition", n)
		}
		raw, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		in := Result{Full: boundedTrack(raw, raw.DurationMs), Preview: boundedTrack(raw, 30000)}
		out := PerformClassical(d.Mutopia, in)
		if out.Full.DurationMs != raw.DurationMs || len(out.Full.Events) != len(in.Full.Events) || !slices.Equal(out.Preview.Events, boundedTrack(out.Full, 30000).Events) {
			t.Fatalf("%d: performance changed the timeline or preview", n)
		}
		onsets := map[int]bool{}
		levels := map[int]bool{}
		counts := map[int]int{}
		for i, e := range out.Full.Events {
			old := in.Full.Events[i]
			if n == 122 {
				old.Channel--
			}
			if e.Type == "noteOn" {
				if e.Velocity < 1 || e.Velocity > 127 {
					t.Fatalf("%d: invalid attack %+v", n, e)
				}
				counts[e.Channel]++
				onsets[e.AtMs] = true
				levels[e.Velocity] = true
				if want.velocity != 0 {
					if old.Velocity != want.velocity {
						t.Fatalf("%d: source now has dynamics", n)
					}
					old.Velocity = e.Velocity
				}
			}
			if old != e {
				t.Fatalf("%d: changed source event %+v to %+v", n, old, e)
			}
		}
		if !maps.Equal(counts, want.attacks) || want.velocity != 0 && len(levels) < 12 {
			t.Errorf("%d: attacks %v, %d dynamics", n, counts, len(levels))
		}
		seen := map[int]bool{}
		previous := -1
		for j, row := range table.Turns {
			at, page := row[0], row[1]
			// The clock starts on page one even when the first bar begins with a rest.
			if j == 0 && (at != 0 || page != 1) || at <= previous || j > 0 && !onsets[at] || page < 1 || page > want.pages {
				t.Errorf("%d: invalid page turn %v", n, row)
			}
			seen[page] = true
			previous = at
		}
		if len(seen) != want.pages {
			t.Errorf("%d: %d pages of %d", n, len(seen), want.pages)
		}
	}
	if len(checked) > 0 {
		t.Errorf("missing page cues for %v", checked)
	}
}
