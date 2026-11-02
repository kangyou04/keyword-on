import {naverBlogId, BlogDiagnosisError} from './keyword-blog.mjs';

export const BLOG_LIST_PAGE_SIZE=30;
export async function listBlogPosts(input,{page=1,fetchImpl=globalThis.fetch,now=new Date()}={}){
 const blogId=naverBlogId(input);
 if(!Number.isInteger(page)||page<1||page>3334)throw new BlogDiagnosisError('글 목록 페이지를 확인해 주세요.');
 const url=new URL('https://blog.naver.com/PostTitleListAsync.naver');
 url.search=new URLSearchParams({blogId,currentPage:String(page),countPerPage:String(BLOG_LIST_PAGE_SIZE)});
 let response;try{response=await fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});}catch{throw new BlogDiagnosisError('공개 글 목록 연결에 실패했습니다.',502);}
 if(!response.ok)throw new BlogDiagnosisError(`공개 글 목록이 HTTP ${response.status}를 반환했습니다.`,502);
 let text='';const decoder=new TextDecoder();
 if(!response.body)throw new BlogDiagnosisError('공개 글 목록 응답이 없습니다.',502);
 for await(const chunk of response.body){text+=decoder.decode(chunk,{stream:true});if(text.length>1048576)throw new BlogDiagnosisError('공개 글 목록 응답이 너무 큽니다.',502);}
 text+=decoder.decode();
 // Naver's pagingHtml contains non-JSON \' escapes. No code evaluation is used.
 let value;try{value=JSON.parse(text.replace(/\\'/g,"'"));}catch{throw new BlogDiagnosisError('공개 글 목록 형식을 확인할 수 없습니다.',502);}
 const total=Number(value.totalCount);
 if(value.resultCode!=='S'||!Array.isArray(value.postList)||!Number.isSafeInteger(total)||total<0||total>100000)throw new BlogDiagnosisError('공개 글 목록 형식을 확인할 수 없습니다.',502);
 const seen=new Set(),posts=value.postList.slice(0,BLOG_LIST_PAGE_SIZE).flatMap(item=>{
  if(!/^\d{1,25}$/.test(item.logNo||'')||seen.has(item.logNo)||item.isPostBlocked||item.isPostNotOpen==='1'||item.openType&&item.openType!=='2')return [];
  let title;try{title=decodeURIComponent(String(item.title||'').replace(/\+/g,' '));}catch{return [];}
  if(!title.trim())return [];seen.add(item.logNo);
  return [{title,link:`https://blog.naver.com/${blogId}/${item.logNo}`}];
 });
 if(posts.length!==value.postList.length||!posts.length&&(page-1)*BLOG_LIST_PAGE_SIZE<total)throw new BlogDiagnosisError('공개 글 목록이 불완전해 다시 확인이 필요합니다.',502);
 return {blogId,blogUrl:`https://blog.naver.com/${blogId}`,title:blogId,posts,totalCount:total,listOffset:(page-1)*BLOG_LIST_PAGE_SIZE,source:'naver-public-post-list',fetchedAt:new Date(now).toISOString()};
}
