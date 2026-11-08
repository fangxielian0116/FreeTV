package uts.sdk.modules.freetvPlayer

import android.app.Activity
import android.app.Dialog
import android.graphics.Typeface
import android.graphics.Rect
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.util.TypedValue
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject

/** Native shell only; resource search and confirmation are owned by shared TypeScript. */
internal class SourcePickerDialog(private val activity: Activity, private val tv: Boolean, private val action: (JSONObject) -> Unit) {
    private val dialog = Dialog(activity)
    private val unit=minOf(activity.resources.displayMetrics.widthPixels/960f,activity.resources.displayMetrics.heightPixels/540f)
    private val compactPhone=!tv&&activity.resources.displayMetrics.widthPixels>activity.resources.displayMetrics.heightPixels
    private fun size(view: TextView,value: Int){if(tv)view.setTextSize(TypedValue.COMPLEX_UNIT_PX,value*unit)else view.textSize=value.toFloat()}
    private fun px(value:Int)=(value*(if(tv)unit else activity.resources.displayMetrics.density)+.5f).toInt()
    private fun buttonBackground(accent:Boolean=false):StateListDrawable {
        val normal=GradientDrawable().apply {setColor(if(accent)0xff237da8.toInt() else 0xff263c55.toInt());cornerRadius=px(7).toFloat()}
        val focused=GradientDrawable().apply {setColor(if(accent)0xff2c91be.toInt() else 0xff34587b.toInt());cornerRadius=px(7).toFloat();setStroke(px(2),0xff91dcff.toInt())}
        return StateListDrawable().apply {if(tv)addState(intArrayOf(android.R.attr.state_focused),focused);addState(intArrayOf(android.R.attr.state_pressed),focused);addState(intArrayOf(),normal)}
    }
    private fun styleButton(button:Button,accent:Boolean=false){button.apply {size(this,if(tv)16 else 13);isAllCaps=false;minimumWidth=0;minWidth=0;minimumHeight=0;minHeight=0;setTextColor(Color.WHITE);setTypeface(Typeface.DEFAULT,Typeface.NORMAL);setPadding(px(if(tv)14 else 10),px(if(tv)8 else 4),px(if(tv)14 else 10),px(if(tv)8 else 4));background=this@SourcePickerDialog.buttonBackground(accent);isFocusable=tv}}
    private val handler = Handler(Looper.getMainLooper())
    private val heading = TextView(activity)
    private val hint = TextView(activity)
    private val query = EditText(activity)
    private val list = LinearLayout(activity)
    private val scroll = ScrollView(activity)
    private val back = Button(activity)
    private var current = JSONObject()
    private var pending: JSONObject? = null
    private val paint = Runnable { pending?.let { draw(it) }; pending = null }
    val id: String get() = current.optString("id")
    private val search=Button(activity)
    init {
        val root=LinearLayout(activity).apply {orientation=LinearLayout.VERTICAL;setPadding(px(if(tv)20 else 12),px(if(tv)16 else 8),px(if(tv)20 else 12),px(if(tv)16 else 8));background=GradientDrawable().apply {setColor(0xff101e2d.toInt());cornerRadius=px(12).toFloat()}}
        heading.setTextColor(Color.WHITE);size(heading,if(tv)20 else 16)
        val top=LinearLayout(activity).apply {gravity=Gravity.CENTER_VERTICAL}
        top.addView(heading,LinearLayout.LayoutParams(0,-2,1f));styleButton(back);back.text="关闭";back.setOnClickListener{send("back")};top.addView(back,LinearLayout.LayoutParams(px(if(tv)104 else 76),px(44)));root.addView(top)
        val searchRow=LinearLayout(activity).apply {gravity=Gravity.CENTER_VERTICAL}
        query.setTextColor(Color.WHITE);query.setHintTextColor(0xffabc1d7.toInt());query.hint="输入片名或其他名称";query.setSingleLine(true);size(query,if(tv)18 else 14);query.setPadding(px(if(tv)12 else 10),0,px(if(tv)12 else 10),0)
        query.background=buttonBackground();searchRow.addView(query,LinearLayout.LayoutParams(0,px(if(tv)48 else 44),1f).apply {rightMargin=px(if(tv)10 else 8)})
        styleButton(search,true);search.text="搜索";search.setOnClickListener{send("search",query.text.toString())};searchRow.addView(search,LinearLayout.LayoutParams(px(if(tv)104 else 64),px(if(tv)48 else 44)))
        query.setOnEditorActionListener{_,_,_->send("search",query.text.toString());true}
        root.addView(searchRow,LinearLayout.LayoutParams(-1,-2).apply {topMargin=px(if(tv)12 else 4);bottomMargin=px(if(tv)10 else 4)})
        if(compactPhone){
            // Landscape touch layout: keep the controls in one row, leaving the
            // majority of the screen for resources instead of a second heading row.
            top.removeView(back);heading.layoutParams=LinearLayout.LayoutParams(px(44),-2).apply {rightMargin=px(6)}
            searchRow.removeView(query);searchRow.removeView(search);root.removeView(searchRow)
            top.addView(query,LinearLayout.LayoutParams(0,px(44),1f).apply {rightMargin=px(8)})
            top.addView(search,LinearLayout.LayoutParams(px(60),px(44)).apply {rightMargin=px(8)})
            top.addView(back,LinearLayout.LayoutParams(px(60),px(44)))
            top.layoutParams=LinearLayout.LayoutParams(-1,-2).apply {bottomMargin=px(4)}
        }
        hint.setTextColor(0xffb6c9d9.toInt());size(hint,if(tv)14 else 11);root.addView(hint,LinearLayout.LayoutParams(-1,-2).apply {bottomMargin=px(if(tv)8 else 2)})
        list.orientation=LinearLayout.VERTICAL;scroll.addView(list);root.addView(scroll,LinearLayout.LayoutParams(-1,0,1f))
        dialog.setContentView(root);dialog.setCancelable(false)
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
        dialog.setOnKeyListener{_,key,event->if(key==KeyEvent.KEYCODE_BACK){if(event.action==KeyEvent.ACTION_UP)send("back");true}else false}
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN)
    }
    private fun send(kind: String, text: String="") {
        val value=JSONObject().put("id",id).put("kind",kind)
        if(kind=="search")value.put("query",text)
        if(kind=="pick")value.put("rowId",text)
        action(value)
    }
    fun render(model: JSONObject) {
        if(!dialog.isShowing) {
            current=model;dialog.show()
            val metrics=dialog.context.resources.displayMetrics
            dialog.window?.setLayout((metrics.widthPixels*(if(tv).92 else .96)).toInt(),(metrics.heightPixels*(if(tv).90 else .96)).toInt())
            draw(model);if(tv)back.requestFocus()
        } else { pending=model;handler.removeCallbacks(paint);handler.postDelayed(paint,60) }
    }
    private fun draw(model: JSONObject) {
        val focused=dialog.currentFocus?.tag as? String
        val y=scroll.scrollY
        val oldStage=current.optString("stage")
        val queryChanged=current.optString("query")!=model.optString("query")
        if(current.optString("query")!=model.optString("query") || query.text.isEmpty())query.setText(model.optString("query"))
        current=model;heading.text=if(compactPhone){if(model.optString("stage")=="episodes")"选集" else "换源"}else model.optString("title");heading.contentDescription=model.optString("title");hint.text=if(compactPhone)model.optString("hint").replace("\n"," · ")else model.optString("hint")
        back.text=if(model.optString("stage")=="episodes"){if(compactPhone)"返回" else "返回候选"}else "关闭"
        list.removeAllViews()
        val rows=model.optJSONArray("rows")
        var focusView: View?=null
        if(rows!=null)for(index in 0 until rows.length()) {
            val row=rows.getJSONObject(index);val rowId=row.getString("id")
            if(row.optBoolean("disabled")){
                val label=TextView(dialog.context).apply {text=row.getString("label");setTextColor(0xffb6c9d9.toInt());size(this,if(tv){if(row.optBoolean("heading"))14 else 15}else 11);setPadding(px(4),px(if(tv)12 else 6),px(4),px(if(tv)6 else 3))}
                list.addView(label,LinearLayout.LayoutParams(-1,-2));continue
            }
            val label=row.getString("label");val detail=row.optString("detail")
            val styled=SpannableString(label+(if(detail.isNotEmpty())"\n"+detail else ""))
            if(detail.isNotEmpty()){styled.setSpan(ForegroundColorSpan(0xffabc1d7.toInt()),label.length+1,styled.length,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);styled.setSpan(RelativeSizeSpan(.86f),label.length+1,styled.length,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)}
            val button=Button(dialog.context).apply {
                styleButton(this);text=styled;gravity=Gravity.START or Gravity.CENTER_VERTICAL;setPadding(px(if(tv)14 else 10),px(if(tv)12 else 6),px(if(tv)14 else 10),px(if(tv)12 else 6));setLineSpacing(px(if(tv)3 else 1).toFloat(),1f);minimumHeight=px(if(tv)68 else 48);isFocusable=tv;tag=rowId
                setOnClickListener{send("pick",rowId)}
            }
            list.addView(button,LinearLayout.LayoutParams(-1,-2).apply {bottomMargin=px(if(tv)8 else 4)})
            if(rowId==focused)focusView=button
        }
        val target=focusView
        if(oldStage!=model.optString("stage")){scroll.post {scroll.scrollTo(0,0);if(tv)back.requestFocus()}}
        else if(queryChanged){scroll.post {scroll.scrollTo(0,0);if(tv&&focused!=null)search.requestFocus()}}
        else if(tv&&target!=null){target.requestFocus();scroll.post {target.requestRectangleOnScreen(Rect(0,0,target.width,target.height),false)}}
        else scroll.post {scroll.scrollTo(0,y)}
    }
    fun dismiss() {handler.removeCallbacksAndMessages(null);pending=null;dialog.dismiss()}
}
