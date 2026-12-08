from database import supabase


def search_documents(query: str):
    response = (
        supabase.table("documents")
        .select("id,title,file_name,page,source_name,source_url,text")
        .text_search("search_vector", query, {"type": "plain", "config": "english"})
        .order("id")
        .limit(5)
        .execute()
    )
    return response.data
