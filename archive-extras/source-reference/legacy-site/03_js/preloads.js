
    (function() {
      var preconnectOrigins = ["https://cdn.shopify.com"];
      var scripts = ["/cdn/shopifycloud/checkout-web/assets/c1/polyfills-legacy.g7eecbbb.js","/cdn/shopifycloud/checkout-web/assets/c1/app-legacy.0vCejAyP.js","/cdn/shopifycloud/checkout-web/assets/c1/630ba094-legacy.Cr6CSOPr.js","/cdn/shopifycloud/checkout-web/assets/c1/4509beb0-legacy.9GTdvav8.js","/cdn/shopifycloud/checkout-web/assets/c1/6a2fc6d6-legacy.DekG6o9U.js","/cdn/shopifycloud/checkout-web/assets/c1/f025431a-legacy.BD6bFdg3.js","/cdn/shopifycloud/checkout-web/assets/c1/6ec9a0fa-legacy.DcYX67SP.js","/cdn/shopifycloud/checkout-web/assets/c1/164ad2e3-legacy.Pj9qaFwv.js","/cdn/shopifycloud/checkout-web/assets/c1/fb3b4968-legacy.DNPKC4tF.js","/cdn/shopifycloud/checkout-web/assets/c1/7d6bf786-legacy.BE_Xn0ZX.js","/cdn/shopifycloud/checkout-web/assets/c1/6b0dea54-legacy.1DHI_rsW.js","/cdn/shopifycloud/checkout-web/assets/c1/0f5b1987-legacy.8FsXi4PA.js","/cdn/shopifycloud/checkout-web/assets/c1/9e5d8eb8-legacy.8Vta7N8I.js","/cdn/shopifycloud/checkout-web/assets/c1/a45fed45-legacy.jWCCTf8S.js","/cdn/shopifycloud/checkout-web/assets/c1/c328865d-legacy.FwqGJurL.js","/cdn/shopifycloud/checkout-web/assets/c1/f1384cc2-legacy.ki8DRZP_.js","/cdn/shopifycloud/checkout-web/assets/c1/3c88b112-legacy.Cd9HoCAV.js","/cdn/shopifycloud/checkout-web/assets/c1/486c3fda-legacy.CjYLHp8G.js","/cdn/shopifycloud/checkout-web/assets/c1/17f6d6d8-legacy.DwliB9Sj.js","/cdn/shopifycloud/checkout-web/assets/c1/19286c78-legacy.YcyJ1QIg.js","/cdn/shopifycloud/checkout-web/assets/c1/cb6adac5-legacy.CQFLeGfZ.js","/cdn/shopifycloud/checkout-web/assets/c1/c7b92b97-legacy.D3Zromh8.js","/cdn/shopifycloud/checkout-web/assets/c1/faece749-legacy.CZBuVRKJ.js","/cdn/shopifycloud/checkout-web/assets/c1/77d9e668-legacy.CfLZgBft.js","/cdn/shopifycloud/checkout-web/assets/c1/83dfec2b-legacy.t5tFAVYF.js","/cdn/shopifycloud/checkout-web/assets/c1/a1157422-legacy.CTHDv8ue.js","/cdn/shopifycloud/checkout-web/assets/c1/2bf7eee5-legacy.HhN3xi4r.js","/cdn/shopifycloud/checkout-web/assets/c1/77821758-legacy.C3AWBOmI.js","/cdn/shopifycloud/checkout-web/assets/c1/8290d306-legacy.7oaaVkP6.js","/cdn/shopifycloud/checkout-web/assets/c1/2c7267bc-legacy.TzgLzC8n.js","/cdn/shopifycloud/checkout-web/assets/c1/37c3ef79-legacy.D_YYohw5.js","/cdn/shopifycloud/checkout-web/assets/c1/3f6edfa7-legacy.CjzJnApb.js","/cdn/shopifycloud/checkout-web/assets/c1/82d59f8f-legacy.yG0CEN7v.js","/cdn/shopifycloud/checkout-web/assets/c1/651bb548-legacy.B3rnA4mi.js","/cdn/shopifycloud/checkout-web/assets/c1/b71b03d1-legacy.D9YqQQMn.js","/cdn/shopifycloud/checkout-web/assets/c1/928dbd30-legacy.B6GuyV2x.js","/cdn/shopifycloud/checkout-web/assets/c1/a8202753-legacy.FoXe354Y.js","/cdn/shopifycloud/checkout-web/assets/c1/17db3e71-legacy.CjTDDUfM.js","/cdn/shopifycloud/checkout-web/assets/c1/2f5db8a5-legacy.CsulkeVe.js","/cdn/shopifycloud/checkout-web/assets/c1/c0466e46-legacy.C1s8oRKe.js","/cdn/shopifycloud/checkout-web/assets/c1/5f07060a-legacy.kJRgAddi.js","/cdn/shopifycloud/checkout-web/assets/c1/83f74304-legacy.lDeqhGvN.js","/cdn/shopifycloud/checkout-web/assets/c1/7edfee1d-legacy.DvACKfSN.js","/cdn/shopifycloud/checkout-web/assets/c1/ce604576-legacy.DDPEvKlV.js","/cdn/shopifycloud/checkout-web/assets/c1/b01c110b-legacy.BS4SsBU2.js","/cdn/shopifycloud/checkout-web/assets/c1/03e3b303-legacy.DJxcjBa9.js","/cdn/shopifycloud/checkout-web/assets/c1/5d731017-legacy.DaP-M5aV.js","/cdn/shopifycloud/checkout-web/assets/c1/f00fed33-legacy.CHGv2ElH.js","/cdn/shopifycloud/checkout-web/assets/c1/94493b3a-legacy.BZ7JqjPB.js","/cdn/shopifycloud/checkout-web/assets/c1/cc41c36d-legacy.7KQz4lM-.js","/cdn/shopifycloud/checkout-web/assets/c1/99cd9b25-legacy.e7LaPZpo.js","/cdn/shopifycloud/checkout-web/assets/c1/676eb8e9-legacy.DgsUE1MA.js","/cdn/shopifycloud/checkout-web/assets/c1/6a8181a5-legacy.Ds0boq68.js","/cdn/shopifycloud/checkout-web/assets/c1/0e3247a0-legacy.IkFOFYPW.js","/cdn/shopifycloud/checkout-web/assets/c1/1dbf806c-legacy.B4c77z_i.js","/cdn/shopifycloud/checkout-web/assets/c1/a56386a6-legacy.BsnQMLw2.js","/cdn/shopifycloud/checkout-web/assets/c1/e1177f6f-legacy.ARc-mfjx.js","/cdn/shopifycloud/checkout-web/assets/c1/0ec0d51e-legacy.B3sVIydf.js","/cdn/shopifycloud/checkout-web/assets/c1/674595ba-legacy.E7H7zMKT.js","/cdn/shopifycloud/checkout-web/assets/c1/173d1fdf-legacy.Cb9YLJjv.js","/cdn/shopifycloud/checkout-web/assets/c1/16138b9e-legacy.IDGCHvTL.js","/cdn/shopifycloud/checkout-web/assets/c1/55432860-legacy.orJbvlK5.js","/cdn/shopifycloud/checkout-web/assets/c1/0be192b6-legacy.DCz6lHcj.js","/cdn/shopifycloud/checkout-web/assets/c1/2bce9289-legacy.CwazCHjj.js","/cdn/shopifycloud/checkout-web/assets/c1/62a11d3e-legacy.Bw49T6g-.js","/cdn/shopifycloud/checkout-web/assets/c1/9a493f3d-legacy.Du_AfEqo.js","/cdn/shopifycloud/checkout-web/assets/c1/402b40d8-legacy.CfWZ3tiY.js","/cdn/shopifycloud/checkout-web/assets/c1/0b39f19a-legacy.BaE64tZi.js","/cdn/shopifycloud/checkout-web/assets/c1/dfb65aab-legacy.CAvYJlgS.js","/cdn/shopifycloud/checkout-web/assets/c1/ee4d5c67-legacy.NhaogT--.js","/cdn/shopifycloud/checkout-web/assets/c1/f3089cd3-legacy.CmiaJFhU.js","/cdn/shopifycloud/checkout-web/assets/c1/e6980119-legacy.ZF-ayuWy.js","/cdn/shopifycloud/checkout-web/assets/c1/53e8828a-legacy.CfqvI7OE.js","/cdn/shopifycloud/checkout-web/assets/c1/4c5b1c9e-legacy.Cqah0J0J.js","/cdn/shopifycloud/checkout-web/assets/c1/a541bc81-legacy.1I0FRmyu.js","/cdn/shopifycloud/checkout-web/assets/c1/2b0d1656-legacy.pYfaCa9p.js","/cdn/shopifycloud/checkout-web/assets/c1/58d39865-legacy.CBZ5yujR.js","/cdn/shopifycloud/checkout-web/assets/c1/64c3067d-legacy.PmzyHUzQ.js","/cdn/shopifycloud/checkout-web/assets/c1/7bd337ea-legacy.DV3Y5Zgp.js","/cdn/shopifycloud/checkout-web/assets/c1/bbe16958-legacy.B02_s5eT.js","/cdn/shopifycloud/checkout-web/assets/c1/a222330e-legacy.Bhswcd1c.js","/cdn/shopifycloud/checkout-web/assets/c1/8d7e1337-legacy.CQ8RWpqZ.js","/cdn/shopifycloud/checkout-web/assets/c1/5bf177e7-legacy.DzLyfM2O.js","/cdn/shopifycloud/checkout-web/assets/c1/4205169c-legacy.wEQ87nH6.js","/cdn/shopifycloud/checkout-web/assets/c1/35185bee-legacy.DAH1xEXp.js","/cdn/shopifycloud/checkout-web/assets/c1/ff52cf6d-legacy.g9Stxh_S.js","/cdn/shopifycloud/checkout-web/assets/c1/74e5a557-legacy.DUYC81RY.js","/cdn/shopifycloud/checkout-web/assets/c1/f4d0afee-legacy.D6fdiWMf.js","/cdn/shopifycloud/checkout-web/assets/c1/0b704646-legacy.C8mnrJY4.js","/cdn/shopifycloud/checkout-web/assets/c1/a7ef2c81-legacy.C3iBlgR-.js","/cdn/shopifycloud/checkout-web/assets/c1/f0b3b291-legacy.LHtBlip3.js","/cdn/shopifycloud/checkout-web/assets/c1/114cc9d1-legacy.BvFx2qFg.js","/cdn/shopifycloud/checkout-web/assets/c1/e7ae9e74-legacy.B_ajJWGw.js","/cdn/shopifycloud/checkout-web/assets/c1/abe8b5f7-legacy.BwdfL3rG.js","/cdn/shopifycloud/checkout-web/assets/c1/91e796b6-legacy.Cek3csW5.js","/cdn/shopifycloud/checkout-web/assets/c1/c380a132-legacy.kEWpy0DG.js","/cdn/shopifycloud/checkout-web/assets/c1/3839d836-legacy.TfC1P7YY.js","/cdn/shopifycloud/checkout-web/assets/c1/72fde58e-legacy.CUTOpvat.js","/cdn/shopifycloud/checkout-web/assets/c1/8cad6ded-legacy.BS6On0kw.js","/cdn/shopifycloud/checkout-web/assets/c1/9e556116-legacy.DAMFfIKt.js","/cdn/shopifycloud/checkout-web/assets/c1/abf134e3-legacy.bsfuQuNz.js","/cdn/shopifycloud/checkout-web/assets/c1/8e6bd8e5-legacy.bY0MbPhb.js","/cdn/shopifycloud/checkout-web/assets/c1/e6a05f36-legacy.BCgkJBTB.js","/cdn/shopifycloud/checkout-web/assets/c1/71b36506-legacy.BX_x2ry5.js","/cdn/shopifycloud/checkout-web/assets/c1/a012ee00-legacy.i-7YJ6Aa.js","/cdn/shopifycloud/checkout-web/assets/c1/7aefefff-legacy.D0Nk3JDr.js","/cdn/shopifycloud/checkout-web/assets/c1/ea392d18-legacy.5MRhXmOM.js","/cdn/shopifycloud/checkout-web/assets/c1/b2ef26e8-legacy.CvOhLDpv.js","/cdn/shopifycloud/checkout-web/assets/c1/99bfe9cf-legacy.detWvAZ6.js","/cdn/shopifycloud/checkout-web/assets/c1/b290e37f-legacy.ahiMyODu.js","/cdn/shopifycloud/checkout-web/assets/c1/3c46c6f5-legacy.Dmzu7gw0.js","/cdn/shopifycloud/checkout-web/assets/c1/dde7c87c-legacy.D-Hth23u.js","/cdn/shopifycloud/checkout-web/assets/c1/46d8f3f9-legacy.DI36gfjj.js","/cdn/shopifycloud/checkout-web/assets/c1/e29daa9a-legacy.B69IzLzJ.js","/cdn/shopifycloud/checkout-web/assets/c1/b2371320-legacy.C3wH4BrC.js","/cdn/shopifycloud/checkout-web/assets/c1/a735741f-legacy.CWSgqudJ.js","/cdn/shopifycloud/checkout-web/assets/c1/8efef14b-legacy.DsY7Lf7w.js","/cdn/shopifycloud/checkout-web/assets/c1/5a1effbb-legacy.H-g2J-jA.js","/cdn/shopifycloud/checkout-web/assets/c1/67e8c664-legacy.DxdmjrmN.js","/cdn/shopifycloud/checkout-web/assets/c1/def19bdd-legacy.3Yhgg8et.js","/cdn/shopifycloud/checkout-web/assets/c1/bdb60128-legacy.BHEBHPvO.js","/cdn/shopifycloud/checkout-web/assets/c1/a0df1226-legacy.c1Om-UGo.js","/cdn/shopifycloud/checkout-web/assets/c1/5d5cabdf-legacy.7xF37E1p.js","/cdn/shopifycloud/checkout-web/assets/c1/e802dddc-legacy.d2qyryhJ.js","/cdn/shopifycloud/checkout-web/assets/c1/21162507-legacy.DqWwuS7k.js","/cdn/shopifycloud/checkout-web/assets/c1/5f1fce8b-legacy.Dffn7rn9.js","/cdn/shopifycloud/checkout-web/assets/c1/139f607b-legacy.DpeP-Qz0.js","/cdn/shopifycloud/checkout-web/assets/c1/8e2be3f2-legacy.BUzm7LlZ.js","/cdn/shopifycloud/checkout-web/assets/c1/bace9a08-legacy.Dwmt8WRj.js","/cdn/shopifycloud/checkout-web/assets/c1/df9a141c-legacy.D5Fri4d8.js","/cdn/shopifycloud/checkout-web/assets/c1/972590c9-legacy.BG3lcwdd.js","/cdn/shopifycloud/checkout-web/assets/c1/bc751930-legacy.BWMKq7FD.js","/cdn/shopifycloud/checkout-web/assets/c1/a70a5b74-legacy.B-et8Ar5.js","/cdn/shopifycloud/checkout-web/assets/c1/b068efe0-legacy.BYOlp41d.js","/cdn/shopifycloud/checkout-web/assets/c1/2692118b-legacy.BNBXKdEb.js","/cdn/shopifycloud/checkout-web/assets/c1/c4303b96-legacy.4n3HPA8R.js","/cdn/shopifycloud/checkout-web/assets/c1/7ee3a05c-legacy.BkpZ8mGO.js","/cdn/shopifycloud/checkout-web/assets/c1/842452fd-legacy.orTcSfuz.js","/cdn/shopifycloud/checkout-web/assets/c1/0d8691fc-legacy.DJviAwb_.js","/cdn/shopifycloud/checkout-web/assets/c1/b0923a20-legacy.CENyjqOS.js","/cdn/shopifycloud/checkout-web/assets/c1/7e9c6d7c-legacy.THbX628x.js","/cdn/shopifycloud/checkout-web/assets/c1/4bb32466-legacy.k1VyXBIz.js","/cdn/shopifycloud/checkout-web/assets/c1/30df5a02-legacy.DLBh6NJS.js","/cdn/shopifycloud/checkout-web/assets/c1/ed37d3c3-legacy.DX76O1ju.js","/cdn/shopifycloud/checkout-web/assets/c1/a67d6039-legacy.Bjxi2e-1.js","/cdn/shopifycloud/checkout-web/assets/c1/cae42c69-legacy.Wd1q_uTO.js","/cdn/shopifycloud/checkout-web/assets/c1/109c16d9-legacy.DMrEoAIN.js","/cdn/shopifycloud/checkout-web/assets/c1/69f8f26d-legacy.Bpb0Rhd6.js","/cdn/shopifycloud/checkout-web/assets/c1/e72406f8-legacy.CV4kFxGv.js"];
      var styles = [];
      var fontPreconnectUrls = [];
      var fontPrefetchUrls = [];
      var imgPrefetchUrls = [];

      function preconnect(url, callback) {
        var link = document.createElement('link');
        link.rel = 'dns-prefetch preconnect';
        link.href = url;
        link.crossOrigin = '';
        link.onload = link.onerror = callback;
        document.head.appendChild(link);
      }

      function preconnectAssets() {
        var resources = preconnectOrigins.concat(fontPreconnectUrls);
        var index = 0;
        (function next() {
          var res = resources[index++];
          if (res) preconnect(res, next);
        })();
      }

      function prefetch(url, as, callback) {
        var link = document.createElement('link');
        if (link.relList.supports('prefetch')) {
          link.rel = 'prefetch';
          link.fetchPriority = 'low';
          link.as = as;
          if (as === 'font') link.type = 'font/woff2';
          link.href = url;
          link.crossOrigin = '';
          link.onload = link.onerror = callback;
          document.head.appendChild(link);
        } else {
          var xhr = new XMLHttpRequest();
          xhr.open('GET', url, true);
          xhr.onloadend = callback;
          xhr.send();
        }
      }

      function prefetchAssets() {
        var resources = [].concat(
          scripts.map(function(url) { return [url, 'script']; }),
          styles.map(function(url) { return [url, 'style']; }),
          fontPrefetchUrls.map(function(url) { return [url, 'font']; }),
          imgPrefetchUrls.map(function(url) { return [url, 'image']; })
        );
        var index = 0;
        function run() {
          var res = resources[index++];
          if (res) prefetch(res[0], res[1], next);
        }
        var next = (self.requestIdleCallback || setTimeout).bind(self, run);
        next();
      }

      function onLoaded() {
        try {
          if (parseFloat(navigator.connection.effectiveType) > 2 && !navigator.connection.saveData) {
            preconnectAssets();
            prefetchAssets();
          }
        } catch (e) {}
      }

      if (document.readyState === 'complete') {
        onLoaded();
      } else {
        addEventListener('load', onLoaded);
      }
    })();
  