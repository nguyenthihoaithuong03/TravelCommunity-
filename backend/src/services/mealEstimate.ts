// Portion assumptions are planning guidance, never a restaurant menu or quote.
export function mealPortions(adults: number, children: number) {
  const servings = Math.ceil(adults + children * 0.5);
  return { servings, description: `Dự toán ${servings} suất tương đương cho ${adults} người lớn, ${children} trẻ em (tạm tính trẻ em bằng nửa suất); điều chỉnh theo tuổi và sức ăn. Chọn món và đồ uống theo thực đơn tại quán; chưa xác minh món chuyên bán.` };
}
