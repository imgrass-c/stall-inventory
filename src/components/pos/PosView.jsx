import React, { useState, useMemo, useEffect } from 'react';
import { Icons } from '../common/Icons';

export default function PosView({
  products = [],
  inventory = [],
  onCheckout,
  onCheckoutSale,
  allEvents = [],
  user,
  onNavigateToProducts
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('全部');
  const [cart, setCart] = useState([]);
  const [discountMode, setDiscountMode] = useState('amount'); // 'amount' (折抵金額) | 'percent' (打折 %)
  const [discountAmount, setDiscountAmount] = useState(0);
  const [discountPercent, setDiscountPercent] = useState(null); // e.g. 90 代表 9折, 85 代表 85折
  const [customDiscountInput, setCustomDiscountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('現金');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastOrderSuccess, setLastOrderSuccess] = useState(null);

  // 銷售通路狀態：'market' (市集現場，扣現場庫存) 或 'online' (網路銷售，扣倉庫庫存)
  const [channelType, setChannelType] = useState('market');
  
  // 可選活動場次（排除已撤攤結算，並依「進行中/當日/最接近日期」優先排序）
  const availableEvents = useMemo(() => {
    const list = (allEvents || []).filter(e => {
      const status = typeof e === 'object' ? e.status : '';
      return status !== '已撤攤結算';
    });

    const now = new Date();
    const todayStr = now.toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '-');
    const todayTime = new Date(todayStr).getTime();

    return [...list].sort((a, b) => {
      const aStart = a.start_date || a.created_at?.split('T')[0] || '';
      const aEnd = a.end_date || aStart;
      const bStart = b.start_date || b.created_at?.split('T')[0] || '';
      const bEnd = b.end_date || bStart;

      // 1. 是否正在進行且日期包含今日
      const aIsToday = aStart && aEnd && aStart <= todayStr && todayStr <= aEnd;
      const bIsToday = bStart && bEnd && bStart <= todayStr && todayStr <= bEnd;
      if (aIsToday && !bIsToday) return -1;
      if (!aIsToday && bIsToday) return 1;

      // 2. 狀態是否為「進行中」
      const aIsActive = a.status === '進行中';
      const bIsActive = b.status === '進行中';
      if (aIsActive && !bIsActive) return -1;
      if (!aIsActive && bIsActive) return 1;

      // 3. 離今日日期最近（取 start_date 與今天的差值）
      const aDist = aStart ? Math.abs(new Date(aStart).getTime() - todayTime) : Infinity;
      const bDist = bStart ? Math.abs(new Date(bStart).getTime() - todayTime) : Infinity;
      if (aDist !== bDist) return aDist - bDist;

      return (b.created_at || '').localeCompare(a.created_at || '');
    });
  }, [allEvents]);

  const [channelName, setChannelName] = useState(() => {
    return availableEvents[0]?.name || '';
  });

  // 當市集活動載入或更新時，若當前選取的 channelName 不在可用活動中（或仍為一般現場），自動預設為最優先活動
  useEffect(() => {
    if (channelType === 'market' && availableEvents.length > 0) {
      const exists = availableEvents.some(e => e.name === channelName);
      if (!exists || channelName === '一般現場' || !channelName) {
        setChannelName(availableEvents[0].name);
      }
    }
  }, [availableEvents, channelType, channelName]);

  // 商品與其所有尺寸 SKU 的對應 Map
  const productSkusMap = useMemo(() => {
    const map = {};
    inventory.forEach(inv => {
      if (!map[inv.product_id]) map[inv.product_id] = [];
      map[inv.product_id].push(inv);
    });
    return map;
  }, [inventory]);

  // 動態分類清單
  const categories = useMemo(() => {
    const set = new Set(['全部']);
    products.forEach(p => { if (p.category) set.add(p.category); });
    return Array.from(set);
  }, [products]);

  // 搜尋與分類過濾
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchCat = categoryFilter === '全部' || p.category === categoryFilter;
      const term = searchTerm.trim().toLowerCase();
      const matchSearch = !term ||
        (p.name && p.name.toLowerCase().includes(term)) ||
        (p.category && p.category.toLowerCase().includes(term)) ||
        (productSkusMap[p.product_id] || []).some(s => s.variant_name && s.variant_name.toLowerCase().includes(term));
      return matchCat && matchSearch;
    });
  }, [products, categoryFilter, searchTerm, productSkusMap]);

  // 加入購物車 (點擊尺寸按鈕)
  const addToCart = (product, sku) => {
    const maxStock = channelType === 'online' ? (sku.home_qty || 0) : (sku.stall_qty || 0);
    if (maxStock <= 0) return;

    setCart(prev => {
      const exist = prev.find(item => item.skuId === sku.sku_id);
      if (exist) {
        if (exist.qty >= maxStock) {
          alert(`已達目前${channelType === 'online' ? '倉庫' : '現場'}可用庫存上限 (${maxStock} 件)`);
          return prev;
        }
        return prev.map(item => item.skuId === sku.sku_id ? { ...item, qty: item.qty + 1 } : item);
      } else {
        return [...prev, {
          skuId: sku.sku_id,
          productId: product.product_id,
          productName: product.name,
          variantName: sku.variant_name,
          price: Number(sku.price) || 0,
          cost: Number(sku.cost) || 0,
          owner: sku.owner || '攤位公家',
          image: product.image_url || '',
          qty: 1,
          maxQty: maxStock
        }];
      }
    });
  };

  // 修改購物車數量
  const updateCartQty = (skuId, delta) => {
    setCart(prev => {
      return prev.map(item => {
        if (item.skuId === skuId) {
          const nextQty = item.qty + delta;
          if (nextQty <= 0) return null;
          if (nextQty > item.maxQty) {
            alert(`已達可用庫存上限 (${item.maxQty} 件)`);
            return item;
          }
          return { ...item, qty: nextQty };
        }
        return item;
      }).filter(Boolean);
    });
  };

  // 計算金額
  const cartTotalOriginal = cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
  const cartTotalItems = cart.reduce((sum, item) => sum + item.qty, 0);
  
  const resetDiscount = () => {
    setDiscountAmount(0);
    setDiscountPercent(null);
    setCustomDiscountInput('');
  };

  // 解析台灣習慣的折數輸入：9 -> 90 (9折), 8.5 / 85 -> 85 (85折), 10/100 -> 100 (原價)
  const parsePercentValue = (raw) => {
    const num = parseFloat(raw);
    if (isNaN(num) || num <= 0) return null;
    if (num === 10 || num >= 100) return 100;
    if (num < 10) return Math.round(num * 100) / 10; // e.g. 9 -> 90, 8.5 -> 85
    return Math.round(num * 10) / 10; // e.g. 85 -> 85
  };

  const handleCustomDiscountChange = (val) => {
    if (discountMode === 'amount') {
      const cleaned = val.replace(/[^\d]/g, '');
      setCustomDiscountInput(cleaned);
      setDiscountAmount(cleaned === '' ? 0 : parseInt(cleaned, 10));
    } else {
      // 允許數字與最多一個小數點 (例如 8.5 折或 85 折)
      const cleaned = val.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
      setCustomDiscountInput(cleaned);
      setDiscountPercent(cleaned === '' ? null : parsePercentValue(cleaned));
    }
  };

  // 若為公關贈送，實收強制歸 0，折讓金額為原價
  const isPRGift = paymentMethod === '公關贈送';
  const rawDiscount = useMemo(() => {
    if (cartTotalOriginal <= 0) return 0;
    if (discountMode === 'amount') {
      return Math.min(cartTotalOriginal, Math.max(0, Math.round(Number(discountAmount) || 0)));
    }
    if (!discountPercent || discountPercent >= 100) return 0;
    const discountedTotal = Math.round(cartTotalOriginal * (discountPercent / 100));
    return Math.max(0, cartTotalOriginal - discountedTotal);
  }, [cartTotalOriginal, discountMode, discountAmount, discountPercent]);

  const effectiveDiscount = isPRGift ? cartTotalOriginal : rawDiscount;
  const finalTotalAmount = Math.max(0, cartTotalOriginal - effectiveDiscount);
  const isOverOriginal = !isPRGift && discountMode === 'amount' && cartTotalOriginal > 0 && discountAmount > cartTotalOriginal;

  // 提交結帳
  const handleCheckoutSubmit = async () => {
    if (cart.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = {
        items: cart,
        paymentMethod: paymentMethod,
        discountAmount: effectiveDiscount,
        originalTotal: cartTotalOriginal,
        finalTotal: finalTotalAmount,
        operator: user?.name || (user?.email ? user.email.split('@')[0] : '現場收銀員'),
        channelType: channelType,
        channelName: channelName,
        eventName: channelType === 'market' ? channelName : ''
      };

      const checkoutFn = onCheckoutSale || onCheckout;
      const res = await checkoutFn(payload);
      if (res && res.success) {
        setLastOrderSuccess({
          orderId: res.orderId,
          total: finalTotalAmount,
          itemsCount: cartTotalItems,
          method: paymentMethod,
          channel: payload.channelName
        });
        setCart([]);
        resetDiscount();
        setIsDrawerOpen(false);
      }
    } catch(err) {
      alert("結帳失敗：" + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row h-full overflow-hidden relative">
      
      {/* ========================================================================= */}
      {/* 📱 左側 / 全螢幕：商品選購陳列區 */}
      {/* ========================================================================= */}
      <div className="flex-1 flex flex-col min-w-0 bg-surface-50 p-3 sm:p-4 md:p-5 overflow-y-auto pb-32 md:pb-6">
        
        {/* 🌟 頂部控制列 (響應式設計：手機大按鈕好按，電腦端精緻適中不佔位) */}
        <div className="space-y-2.5 sm:space-y-3 mb-3.5 flex-shrink-0 bg-surface-50">
          
          {/* 搜尋欄 */}
          <div className="relative">
            <Icons.Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="快速搜尋商品名稱、款式、尺寸 (如: 貓貓白色, L)..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full bg-white border-2 border-slate-200 rounded-2xl pl-12 pr-10 py-2.5 sm:py-3 text-sm sm:text-base font-bold text-slate-900 focus:outline-none focus:border-rose-400 shadow-sm"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1">
                <Icons.Close className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* 銷售通路快速切換列 (手機版超大友善觸控，電腦端精緻適中) */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5">
            <div className="flex bg-white p-1 sm:p-1.5 rounded-2xl border-2 border-slate-200 shadow-sm w-full sm:w-auto">
              <button
                type="button"
                onClick={() => { setChannelType('market'); setChannelName(availableEvents[0]?.name || '一般現場'); }}
                className={`flex-1 sm:flex-initial min-h-[48px] sm:min-h-[44px] px-4 sm:px-4 py-2.5 sm:py-2 rounded-xl transition flex items-center justify-center gap-2 text-sm sm:text-sm md:text-base font-black ${
                  channelType === 'market' ? 'bg-rose-500 text-white shadow-md' : 'text-slate-600 hover:text-slate-900 active:bg-slate-100'
                }`}
              >
                <Icons.Flag className="w-5 h-5 sm:w-4 sm:h-4 flex-shrink-0" />
                <span className="whitespace-nowrap">市集現場 (扣現場)</span>
              </button>
              <button
                type="button"
                onClick={() => { setChannelType('online'); setChannelName('7-11 賣貨便'); }}
                className={`flex-1 sm:flex-initial min-h-[48px] sm:min-h-[44px] px-4 sm:px-4 py-2.5 sm:py-2 rounded-xl transition flex items-center justify-center gap-2 text-sm sm:text-sm md:text-base font-black ${
                  channelType === 'online' ? 'bg-purple-600 text-white shadow-md' : 'text-slate-600 hover:text-slate-900 active:bg-slate-100'
                }`}
              >
                <Icons.Store className="w-5 h-5 sm:w-4 sm:h-4 flex-shrink-0" />
                <span className="whitespace-nowrap">網路銷售 (扣倉庫)</span>
              </button>
            </div>

            {/* 通路細項選擇器 */}
            {channelType === 'market' ? (
              <select
                value={channelName}
                onChange={e => setChannelName(e.target.value)}
                className="w-full sm:w-auto min-h-[48px] sm:min-h-[44px] bg-white border-2 border-rose-300 rounded-2xl px-4 py-2 text-sm sm:text-sm md:text-base font-black text-rose-700 shadow-sm focus:outline-none focus:border-rose-500"
              >
                {availableEvents.length === 0 ? (
                  <option value="" disabled>尚未建立市集活動 (請至「市集控管」建立)</option>
                ) : (
                  availableEvents.map(e => (
                    <option key={e.event_id || e.name} value={e.name}>
                      {e.name} {e.status === '進行中' ? '(進行中)' : ''}
                    </option>
                  ))
                )}
              </select>
            ) : (
              <select
                value={channelName}
                onChange={e => setChannelName(e.target.value)}
                className="w-full sm:w-auto min-h-[48px] sm:min-h-[44px] bg-white border-2 border-purple-300 rounded-2xl px-4 py-2 text-sm sm:text-sm md:text-base font-black text-purple-700 shadow-sm focus:outline-none focus:border-purple-500"
              >
                <option value="7-11 賣貨便">7-11 賣貨便</option>
                <option value="官方網站">官方網站</option>
                <option value="蝦皮購物">蝦皮購物</option>
                <option value="IG 私訊訂單">IG 私訊訂單</option>
                <option value="其他網路通路">其他網路通路</option>
              </select>
            )}
          </div>

          {/* 🌟 分類標籤滑動列 */}
          <div className="flex items-center gap-2 overflow-x-auto pt-1 pb-1.5 no-scrollbar">
            {categories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[40px] sm:min-h-[44px] px-4 sm:px-5 py-1.5 sm:py-2 rounded-2xl text-xs sm:text-sm md:text-base font-black whitespace-nowrap transition shadow-sm flex-shrink-0 ${
                  categoryFilter === cat
                    ? 'bg-rose-500 text-white shadow-rose-200 ring-2 ring-rose-400'
                    : 'bg-white text-slate-800 hover:bg-slate-100 border-2 border-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

        </div>

        {/* 🌟 商品網格 (採用自適應網格：手機單欄/平板雙欄/桌機依寬度彈性排列) */}
        {filteredProducts.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
            <div className="w-16 h-16 rounded-3xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
              <Icons.Products className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-slate-700">查無符合商品</h3>
            <p className="text-sm text-slate-400 mt-1 font-bold">請嘗試不同關鍵字或切換分類</p>
            {products.length === 0 && (
              <button
                onClick={onNavigateToProducts}
                className="mt-4 px-5 py-2.5 bg-rose-500 text-white text-sm font-black rounded-2xl shadow-md"
              >
                前往商品建檔
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-4">
            {filteredProducts.map(product => {
              const skus = productSkusMap[product.product_id] || [];
              const totalStall = skus.reduce((sum, s) => sum + (s.stall_qty || 0), 0);
              const totalHome = skus.reduce((sum, s) => sum + (s.home_qty || 0), 0);

              return (
                <div
                  key={product.product_id}
                  className="bg-white border-2 border-slate-200 rounded-3xl overflow-hidden shadow-card flex flex-col justify-between"
                >
                  {/* 商品縮圖與庫存總覽 */}
                  <div className="relative aspect-video sm:aspect-[4/3] bg-slate-100 overflow-hidden flex items-center justify-center">
                    {product.image_url ? (
                      <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
                    ) : (
                      <Icons.Image className="w-12 h-12 text-slate-300" />
                    )}
                    <span className="absolute top-2.5 right-2.5 bg-slate-900/90 backdrop-blur-sm text-white text-xs font-black px-2.5 py-1 rounded-full shadow-md whitespace-nowrap">
                      現場: {totalStall} • 倉庫: {totalHome}
                    </span>
                  </div>

                  {/* 商品名稱與規格尺寸按鈕 */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
                    <div>
                      <span className="bg-rose-50 text-rose-600 px-2 py-0.5 rounded-md text-[11px] font-black border border-rose-100 uppercase">
                        {product.category || '衣服'}
                      </span>
                      <h4 className="font-black text-slate-900 text-base sm:text-lg line-clamp-1 mt-1" title={product.name}>
                        {product.name}
                      </h4>
                    </div>

                    {/* 🌟 尺寸 / 規格 SKU 按鈕 (強制單行水平對齊 whitespace-nowrap，絕不垂直折行擠壓) */}
                    <div className="space-y-1.5 sm:space-y-2">
                      {skus.map(sku => {
                        const inCart = cart.find(c => c.skuId === sku.sku_id);
                        const stallStock = Number(sku.stall_qty) || 0;
                        const homeStock = Number(sku.home_qty) || 0;
                        const currentStock = channelType === 'online' ? homeStock : stallStock;
                        const isOutOfStock = currentStock <= 0;

                        return (
                          <button
                            key={sku.sku_id}
                            disabled={isOutOfStock}
                            onClick={() => addToCart(product, sku)}
                            className={`w-full min-h-[48px] sm:min-h-[52px] px-3.5 py-2 rounded-2xl text-left transition border-2 flex items-center justify-between gap-1.5 active:scale-98 ${
                              isOutOfStock
                                ? 'bg-slate-50 text-slate-400 border-slate-100 cursor-not-allowed opacity-60'
                                : inCart
                                ? 'bg-rose-50 border-rose-500 text-rose-700 shadow-md ring-2 ring-rose-300'
                                : 'bg-surface-50 hover:bg-slate-100 text-slate-900 border-slate-200'
                            }`}
                          >
                            {/* 左側：尺寸字母 + 現倉庫存標示 (不折行) */}
                            <div className="flex items-baseline gap-1.5 min-w-0 overflow-hidden whitespace-nowrap">
                              <span className="font-black text-base sm:text-lg text-slate-900 flex-shrink-0">
                                {sku.variant_name}
                              </span>
                              <span className="text-xs sm:text-sm text-slate-600 font-bold truncate">
                                (現 <span className={`font-black ${stallStock > 0 ? 'text-rose-600 font-mono' : 'text-slate-400'}`}>{stallStock}</span> / 倉 <span className="font-black text-slate-800 font-mono">{homeStock}</span>)
                              </span>
                            </div>

                            {/* 右側：售價 + 購物車件數徽章 (不折行) */}
                            <div className="flex items-center gap-1.5 flex-shrink-0 font-mono font-black text-base sm:text-lg text-rose-600 whitespace-nowrap">
                              <span>${sku.price}</span>
                              {inCart && (
                                <span className="bg-rose-600 text-white text-xs w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center font-bold shadow-sm">
                                  {inCart.qty}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 🛒 手機端底部浮動購物車條 (Floating Bottom Cart Bar) */}
      {/* ========================================================================= */}
      {cart.length > 0 && !isDrawerOpen && (
        <div className="md:hidden fixed bottom-20 left-3.5 right-3.5 z-30 animate-in slide-in-from-bottom-5">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="w-full bg-slate-900 text-white p-3.5 sm:p-4 rounded-2xl shadow-2xl flex items-center justify-between border border-slate-700 active:scale-98"
          >
            <div className="flex items-center gap-2">
              <span className="bg-rose-500 text-white text-xs sm:text-sm font-black px-2.5 py-1 rounded-full">
                {cartTotalItems} 件
              </span>
              <span className="text-xs sm:text-sm font-bold text-slate-300 truncate max-w-[150px]">
                {channelType === 'online' ? `網路 (${channelName})` : `現場 (${channelName})`}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-black text-base sm:text-xl font-mono text-rose-400">
                NT$ {finalTotalAmount.toLocaleString()}
              </span>
              <span className="text-xs sm:text-sm bg-rose-500 text-white font-black px-3 py-1.5 rounded-xl whitespace-nowrap">
                結帳明細
              </span>
            </div>
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 📦 桌面側邊 / 手機端滑出式結帳抽屜 (Sliding Bottom Sheet Drawer) */}
      {/* ========================================================================= */}
      {isDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 transition-opacity"
          onClick={() => setIsDrawerOpen(false)}
        />
      )}
      <aside className={`
        fixed md:static inset-x-0 bottom-0 z-50 md:z-auto
        w-full md:w-72 lg:w-80 xl:w-96 bg-white border-t md:border-t-0 md:border-l border-slate-200
        p-4 sm:p-5 pb-8 sm:pb-5 flex flex-col justify-between shadow-2xl md:shadow-none flex-shrink-0
        transition-transform duration-300 ease-out
        ${isDrawerOpen ? 'translate-y-0 max-h-[90vh] rounded-t-3xl overflow-y-auto' : 'translate-y-full md:translate-y-0 hidden md:flex'}
      `}>
        
        {/* 抽屜頂部標題與關閉按鈕 */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-black flex-shrink-0">
              <Icons.Pos className="w-4 h-4 sm:w-5 sm:h-5 text-rose-600" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-sm sm:text-base">收銀結帳明細 ({cartTotalItems} 件)</h3>
              <p className="text-xs text-slate-400 font-bold">通路: {channelName}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-1">
            {cart.length > 0 && (
              <button onClick={() => { setCart([]); resetDiscount(); }} className="text-xs text-slate-400 hover:text-rose-600 font-bold px-2 py-1">
                清空
              </button>
            )}
            <button onClick={() => setIsDrawerOpen(false)} className="md:hidden text-slate-400 hover:text-slate-700 p-1.5">
              <Icons.Close className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>
        </div>

        {/* 購物車品項列表 */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 my-2 max-h-60 md:max-h-none">
          {cart.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs sm:text-sm font-bold space-y-1">
              <p>購物車空空如也</p>
              <p className="text-xs text-slate-300">請點選左側服飾尺寸加入結帳</p>
            </div>
          ) : (
            cart.map(item => (
              <div key={item.skuId} className="py-2.5 sm:py-3 flex items-center justify-between text-xs sm:text-sm">
                <div className="overflow-hidden pr-2">
                  <div className="font-black text-slate-900 text-xs sm:text-sm truncate">{item.productName}</div>
                  <div className="text-[11px] sm:text-xs text-slate-500 font-bold flex items-center gap-1 mt-0.5">
                    <span className="bg-rose-50 text-rose-600 px-1.5 py-0.2 rounded font-black">{item.variantName}</span>
                    <span>${item.price}</span>
                    <span className="text-purple-600 font-bold">[{item.owner}]</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.skuId, -1)}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-surface-50 border border-slate-200 flex items-center justify-center text-slate-700 font-black hover:bg-slate-100 text-sm sm:text-base"
                  >
                    -
                  </button>
                  <span className="font-black font-mono text-sm sm:text-base w-4 sm:w-5 text-center">{item.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.skuId, 1)}
                    disabled={item.qty >= item.maxQty}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-surface-50 border border-slate-200 flex items-center justify-center text-slate-700 font-black hover:bg-slate-100 disabled:opacity-30 text-sm sm:text-base"
                  >
                    +
                  </button>
                  <span className="font-black font-mono text-sm sm:text-base text-slate-900 w-14 sm:w-16 text-right">
                    ${item.price * item.qty}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* 折讓與付款方式控制 */}
        <div className="space-y-3 pt-3 border-t border-slate-100">
          
          {/* 折扣選擇 (快捷折讓 + 自訂金額 / 自訂折數) */}
          <div>
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <span className="text-xs font-black text-slate-600">折扣 / 折讓：</span>
              {!isPRGift && (
                <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-black">
                  <button
                    type="button"
                    onClick={() => {
                      if (discountMode !== 'amount') {
                        setDiscountMode('amount');
                        resetDiscount();
                      }
                    }}
                    className={`px-2 py-0.5 rounded-md transition ${
                      discountMode === 'amount' ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    折抵金額
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (discountMode !== 'percent') {
                        setDiscountMode('percent');
                        resetDiscount();
                      }
                    }}
                    className={`px-2 py-0.5 rounded-md transition ${
                      discountMode === 'percent' ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    打折 %
                  </button>
                </div>
              )}
            </div>

            {isPRGift ? (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-xs font-black text-center">
                🎁 公關贈送模式：整單全額折讓 (實收 NT$ 0)
              </div>
            ) : discountMode === 'amount' ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-4 gap-1.5 text-xs sm:text-sm">
                  {[0, 30, 50, 100].map(disc => (
                    <button
                      key={disc}
                      type="button"
                      onClick={() => { setDiscountAmount(disc); setCustomDiscountInput(''); }}
                      className={`min-h-[40px] sm:min-h-[44px] rounded-xl font-black transition ${
                        discountAmount === disc && customDiscountInput === ''
                          ? 'bg-rose-500 text-white shadow-sm'
                          : 'bg-surface-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {disc === 0 ? '無折扣' : `-$${disc}`}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 bg-surface-50 px-2.5 py-1.5 rounded-xl border border-slate-200 focus-within:border-rose-400 focus-within:bg-white transition">
                  <span className="text-xs font-black text-slate-500 whitespace-nowrap">自訂折讓</span>
                  <div className="relative flex-1 flex items-center">
                    <span className="text-sm font-black text-rose-500 mr-1 select-none">-$</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="輸入金額"
                      value={customDiscountInput}
                      onChange={e => handleCustomDiscountChange(e.target.value)}
                      onFocus={e => setTimeout(() => e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)}
                      className="w-full bg-transparent text-base font-black font-mono text-rose-600 placeholder:text-slate-300 placeholder:font-sans placeholder:text-xs focus:outline-none py-1"
                    />
                    {(customDiscountInput !== '' || discountAmount > 0) && (
                      <button
                        type="button"
                        onClick={resetDiscount}
                        className="ml-1 w-6 h-6 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center text-xs font-black flex-shrink-0"
                        title="清除折扣"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
                {isOverOriginal && (
                  <p className="text-[11px] font-bold text-amber-600 px-1">
                    已超過商品原價，實收將自動以 NT$ 0 計算
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="grid grid-cols-4 gap-1.5 text-xs sm:text-sm">
                  {[
                    { label: '原價', val: null },
                    { label: '9折', val: 90 },
                    { label: '85折', val: 85 },
                    { label: '8折', val: 80 }
                  ].map(preset => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => { setDiscountPercent(preset.val); setCustomDiscountInput(''); }}
                      className={`min-h-[40px] sm:min-h-[44px] rounded-xl font-black transition ${
                        discountPercent === preset.val && customDiscountInput === ''
                          ? 'bg-rose-500 text-white shadow-sm'
                          : 'bg-surface-50 hover:bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 bg-surface-50 px-2.5 py-1.5 rounded-xl border border-slate-200 focus-within:border-rose-400 focus-within:bg-white transition">
                  <span className="text-xs font-black text-slate-500 whitespace-nowrap">自訂折數</span>
                  <div className="relative flex-1 flex items-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="例: 9 或 85"
                      value={customDiscountInput}
                      onChange={e => handleCustomDiscountChange(e.target.value)}
                      onFocus={e => setTimeout(() => e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)}
                      className="w-full bg-transparent text-base font-black font-mono text-rose-600 placeholder:text-slate-300 placeholder:font-sans placeholder:text-xs focus:outline-none py-1"
                    />
                    <span className="text-xs font-black text-slate-500 ml-1 select-none whitespace-nowrap">折</span>
                    {(customDiscountInput !== '' || discountPercent !== null) && (
                      <button
                        type="button"
                        onClick={resetDiscount}
                        className="ml-1.5 w-6 h-6 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center text-xs font-black flex-shrink-0"
                        title="清除折扣"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
                {discountPercent && discountPercent < 100 && (
                  <p className="text-[11px] font-bold text-rose-600 px-1">
                    套用 {discountPercent % 10 === 0 ? discountPercent / 10 : discountPercent} 折{cartTotalOriginal > 0 ? `（折抵 -$${effectiveDiscount}）` : ''}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 收款方式 */}
          <div>
            <span className="text-xs font-black text-slate-600 block mb-1">收款方式：</span>
            <div className="grid grid-cols-3 gap-1.5 text-xs sm:text-sm font-black">
              {['現金', 'LinePay', 'Apple Pay', '轉帳', '公關贈送'].map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`min-h-[42px] sm:min-h-[46px] rounded-xl transition flex items-center justify-center border-2 ${
                    paymentMethod === m
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-surface-50 text-slate-700 hover:bg-slate-100 border-slate-200'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* 金額總計與確認結帳 */}
          <div className="bg-surface-50 p-3 sm:p-3.5 rounded-2xl border-2 border-slate-200 space-y-1">
            <div className="flex justify-between text-xs sm:text-sm text-slate-500 font-bold">
              <span>原價: ${cartTotalOriginal}</span>
              {effectiveDiscount > 0 && <span className="text-rose-600 font-black">折讓: -${effectiveDiscount}</span>}
            </div>
            <div className="flex justify-between items-baseline pt-1 border-t border-slate-200">
              <span className="text-xs sm:text-sm font-black text-slate-900">應收金額：</span>
              <span className="text-2xl sm:text-3xl font-black text-rose-600 font-mono">
                NT$ {finalTotalAmount.toLocaleString()}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCheckoutSubmit}
            disabled={cart.length === 0 || isSubmitting}
            className="w-full min-h-[50px] sm:min-h-[56px] bg-rose-500 hover:bg-rose-600 disabled:bg-slate-200 disabled:text-slate-400 text-white font-black rounded-2xl text-base sm:text-lg transition shadow-md flex items-center justify-center gap-2 active:scale-98"
          >
            <Icons.Check className="w-5 h-5 text-white" />
            <span>{isSubmitting ? '結帳處理中...' : `確認送出結帳 (NT$ ${finalTotalAmount})`}</span>
          </button>
        </div>

      </aside>

      {/* 結帳成功提示彈窗 */}
      {lastOrderSuccess && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center space-y-4 border border-slate-200">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
              <Icons.Check className="w-8 h-8 text-emerald-600" />
            </div>
            <div>
              <span className="bg-emerald-100 text-emerald-800 text-xs font-black px-3 py-1 rounded-full uppercase">
                結帳完成
              </span>
              <h3 className="text-2xl font-black text-slate-900 mt-2 font-mono">NT$ {lastOrderSuccess.total}</h3>
              <p className="text-sm text-slate-600 font-bold mt-1">
                {lastOrderSuccess.channel} • {lastOrderSuccess.method} • {lastOrderSuccess.itemsCount} 件商品
              </p>
              <p className="text-xs font-mono text-slate-400 mt-0.5">{lastOrderSuccess.orderId}</p>
            </div>
            <button
              onClick={() => setLastOrderSuccess(null)}
              className="w-full py-3.5 bg-slate-900 hover:bg-slate-800 text-white font-black rounded-2xl text-sm transition shadow-md"
            >
              完成，繼續下一筆收銀
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
