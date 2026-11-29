import TaskCategoryForm from "./TaskCategoryForm";

export default function CreateTaskCategory() {
  return <TaskCategoryForm initialValues={{ name: "", description: "" }} />;
}
